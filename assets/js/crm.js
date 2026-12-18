// CRM Harington — client Supabase, contrôle d'accès, menu et utilitaires communs.
// Chaque page appelle CRM.acces('chemin/page.html') puis lit ses données via CRM.db.
(function () {
  'use strict';

  var cfg = window.CRM_CONFIG || {};
  var racine = document.body.getAttribute('data-racine') || '';
  var configure = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  var db = configure ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'harrypilot-crm' }
  }) : null;

  // ---------- Formats ----------
  var nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function n0(v) { return v == null || v === '' || isNaN(Number(v)) ? '—' : nf0.format(Number(v)); }
  function eur(v) { return v == null || v === '' || isNaN(Number(v)) ? '—' : nf0.format(Number(v)) + ' €'; }
  function dateFr(v) { return v ? new Date(v).toLocaleDateString('fr-FR') : '—'; }

  var LIBELLES = {
    statut: { prospect: 'Prospect', client: 'Client', ancien_client: 'Ancien client', partenaire: 'Partenaire' },
    etape: { qualification: 'Qualification', besoin: 'Besoin', positionnement: 'Positionnement', proposition: 'Proposition',
             negociation: 'Négociation', gagnee: 'Gagnée', perdue: 'Perdue' },
    activite: { rdv_decouverte: 'RDV découverte', rdv_suivi: 'RDV de suivi', rdv_autre: 'RDV autre', appel: 'Appel',
                email: 'E-mail', note: 'Note', tache: 'Tâche' },
    role: { commercial: 'Commercial', recruteur: 'Chargé de recrutement', directeur: 'Directeur commercial', admin: 'Administrateur' }
  };

  // ---------- Messages ----------
  function setStatus(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.classList.remove('is-ok', 'is-error');
    if (kind) el.classList.add(kind === 'ok' ? 'is-ok' : 'is-error');
  }
  function errText(err) {
    var m = (err && (err.message || err.error_description)) || '';
    if (/Invalid login credentials/i.test(m)) return 'E-mail ou mot de passe incorrect.';
    if (/Email not confirmed/i.test(m)) return "Votre adresse n'est pas encore confirmée : cliquez sur le lien reçu par e-mail.";
    // Supabase masque l'erreur du déclencheur d'inscription : c'est le refus d'une adresse non autorisée.
    if (/Adresse non autorisée|Database error saving new user/i.test(m)) return 'Adresse non autorisée : utilisez votre adresse Harington.';
    if (/rate limit|too many/i.test(m)) return 'Trop de tentatives : réessayez dans quelques minutes.';
    if (/row-level security|permission denied/i.test(m)) return 'Action non autorisée.';
    if (/duplicate key|comptes_nom_unique/i.test(m)) return 'Ce compte existe déjà.';
    if (/violates check constraint/i.test(m)) return "Une valeur saisie n'est pas au bon format.";
    return m || 'Une erreur est survenue. Réessayez.';
  }

  // ---------- Menu ----------
  // « avenir » : rubrique prévue, pas encore développée.
  var MENU = [
    { nom: 'Comptes', href: 'comptes/index.html' },
    { nom: 'Contacts', href: 'contacts/index.html', avenir: true },
    { nom: 'Pipeline', href: 'pipeline/index.html', avenir: true },
    { nom: 'Activités', href: 'activites/index.html', avenir: true }
  ];
  function menu(profil, page) {
    var nav = document.getElementById('nav');
    if (!nav) return;
    var html = '<div class="marque"><img src="' + racine + 'logo-harington.png" alt="Harington"><span>CRM</span></div><ul class="menu">';
    MENU.forEach(function (x) {
      html += x.avenir
        ? '<li><span class="inactif">' + esc(x.nom) + ' <small>à venir</small></span></li>'
        : '<li><a href="' + racine + x.href + '"' + (x.href === page ? ' aria-current="page"' : '') + '>' + esc(x.nom) + '</a></li>';
    });
    html += '<li><a href="https://my.harrypilot.fr/">Portail du siège ↗</a></li>';
    var nomAff = [profil.prenom, profil.nom].filter(Boolean).join(' ') || profil.email;
    var ini = (((profil.prenom || '').charAt(0) + (profil.nom || '').charAt(0)) || profil.email.charAt(0)).toUpperCase();
    html += '</ul><div class="moi"><span class="avatar" aria-hidden="true">' + esc(ini) + '</span><div><strong>' + esc(nomAff) +
      '</strong><span class="small" style="color: var(--bord)">' + esc(LIBELLES.role[profil.role] || profil.role) +
      '</span><button type="button" id="deconnexion">Se déconnecter</button></div></div>';
    nav.innerHTML = html;
    document.getElementById('deconnexion').addEventListener('click', async function () {
      await db.auth.signOut({ scope: 'local' });
      location.replace(racine + 'connexion.html');
    });
  }

  // ---------- Accès ----------
  // Exige une session ; renvoie { session, profil }. Le filtrage des données est fait par la base (RLS).
  async function acces(page) {
    if (!configure) {
      document.querySelector('main').innerHTML = '<div class="bandeau">Le CRM n\'est pas encore relié à sa base de données. Renseignez assets/js/config.js.</div>';
      throw new Error('non configuré');
    }
    var s = await db.auth.getSession();
    var session = s.data && s.data.session;
    if (!session) {
      location.replace(racine + 'connexion.html?suite=' + encodeURIComponent(page));
      throw new Error('non connecté');
    }
    var r = await db.from('profils').select('*').eq('id', session.user.id).single();
    var profil = r.data;
    if (!profil || !profil.actif) {
      document.querySelector('main').innerHTML = '<div class="bandeau">Votre compte n\'est pas activé. Contactez l\'administrateur du CRM.</div>';
      throw new Error('profil inactif');
    }
    profil.manager = profil.role === 'directeur' || profil.role === 'admin';
    menu(profil, page);
    return { session: session, profil: profil };
  }

  window.CRM = {
    db: db, racine: racine, acces: acces, esc: esc, n0: n0, eur: eur, dateFr: dateFr,
    LIBELLES: LIBELLES, setStatus: setStatus, errText: errText, MENU: MENU
  };
})();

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
    activite: { entretien_telephonique: 'Entretien téléphonique', entretien_visio: 'Entretien visio',
                entretien_physique: 'Entretien physique', presentation_client: 'Présentation client', appel: 'Appel',
                email: 'E-mail', linkedin: 'LinkedIn', note: 'Note', rappel: 'Rappel', tache: 'Tâche',
                rdv_decouverte: 'RDV découverte', rdv_suivi: 'RDV de suivi', rdv_autre: 'RDV autre' },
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
    { section: 'Recrutement', items: [
      { nom: 'Trouver un profil', href: 'matching/index.html' },
      { nom: 'Candidats', href: 'candidats/index.html', actif: ['candidats/fiche.html'] },
      { nom: 'Pipeline', href: 'candidats/pipeline.html' }
    ] },
    { section: 'Commerce', items: [
      { nom: 'Besoins', href: 'besoins/index.html', actif: ['besoins/fiche.html'] },
      { nom: 'Positionnements', href: 'positionnements/index.html' },
      { nom: 'Comptes', href: 'comptes/index.html', actif: ['comptes/fiche.html'] },
      { nom: 'Contacts', href: 'contacts/index.html' }
    ] },
    { section: 'Ressources', items: [
      { nom: 'Consultants', href: 'ressources/index.html', actif: ['ressources/fiche.html'] }
    ] }
  ];
  function menu(profil, page) {
    var nav = document.getElementById('nav');
    if (!nav) return;
    var html = '<div class="marque"><img src="' + racine + 'logo-harington.png" alt="Harington"><span>CRM</span></div><ul class="menu">';
    MENU.forEach(function (sec) {
      html += '<li class="section">' + esc(sec.section) + '</li>';
      sec.items.forEach(function (x) {
        var courant = x.href === page || (x.actif || []).indexOf(page) >= 0;
        html += x.avenir
          ? '<li><span class="inactif">' + esc(x.nom) + ' <small>à venir</small></span></li>'
          : '<li><a href="' + racine + x.href + '"' + (courant ? ' aria-current="page"' : '') + '>' + esc(x.nom) + '</a></li>';
      });
    });
    html += '<li class="section">Liens</li><li><a href="https://my.harrypilot.fr/">Portail du siège ↗</a></li>';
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

  // ---------- Listes de valeurs (table « listes ») ----------
  var cacheListes = null;
  async function listes() {
    if (cacheListes) return cacheListes;
    var r = await db.from('listes').select('liste, code, libelle, ordre').eq('actif', true).order('ordre');
    cacheListes = {};
    (r.data || []).forEach(function (x) { (cacheListes[x.liste] = cacheListes[x.liste] || []).push(x); });
    return cacheListes;
  }
  function libelle(liste, code) {
    var l = (cacheListes && cacheListes[liste]) || [];
    for (var i = 0; i < l.length; i++) if (l[i].code === code) return l[i].libelle;
    return code || '—';
  }
  function options(liste, choisi, vide) {
    var l = (cacheListes && cacheListes[liste]) || [];
    return (vide !== undefined ? '<option value="">' + esc(vide) + '</option>' : '') + l.map(function (x) {
      return '<option value="' + esc(x.code) + '"' + (x.code === choisi ? ' selected' : '') + '>' + esc(x.libelle) + '</option>';
    }).join('');
  }
  function nomComplet(p) { return p ? ([p.prenom, p.nom].filter(Boolean).join(' ') || p.email || '—') : '—'; }
  // « a, b , c » → ['a','b','c']
  function tableau(v) { return String(v || '').split(/[,;\n]/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function delai(d) {
    if (!d) return '—';
    var j = Math.floor((Date.now() - new Date(d)) / 86400000);
    if (j < 1) return "aujourd'hui";
    if (j < 31) return 'il y a ' + j + ' j';
    if (j < 365) return 'il y a ' + Math.floor(j / 30) + ' mois';
    return 'il y a ' + Math.floor(j / 365) + ' an' + (j >= 730 ? 's' : '');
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
    profil.recruteur = profil.manager || profil.role === 'recruteur';
    menu(profil, page);
    return { session: session, profil: profil };
  }

  // ---------- Microsoft 365 (connexion et envoi par Outlook via Microsoft Graph) ----------
  var SCOPES_MS = 'openid email profile offline_access User.Read Mail.Send';
  function connexionMicrosoft(page) {
    return db.auth.signInWithOAuth({ provider: 'azure', options: { scopes: SCOPES_MS, redirectTo: location.origin + '/' + (page || 'candidats/index.html') } });
  }
  // Jeton Microsoft Graph de la session (présent si la personne s'est connectée avec Microsoft ; valable environ une heure)
  async function jetonGraph() {
    var s = await db.auth.getSession();
    return (s.data && s.data.session && s.data.session.provider_token) || null;
  }
  function base64(buffer) {
    var octets = new Uint8Array(buffer), s = '';
    for (var i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000));
    return btoa(s);
  }
  // message : { a: [e-mails], cc: [e-mails], objet, html, pieces: [{ nom, type, contenu (ArrayBuffer) }] }
  async function envoyerOutlook(message) {
    var jeton = await jetonGraph();
    if (!jeton) { var e = new Error('microsoft'); e.code = 'microsoft'; throw e; }
    var dest = function (l) { return (l || []).map(function (x) { return { emailAddress: { address: x } }; }); };
    var r = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
      method: 'POST', headers: { Authorization: 'Bearer ' + jeton, 'Content-Type': 'application/json' },
      body: JSON.stringify({ saveToSentItems: true, message: {
        subject: message.objet, body: { contentType: 'HTML', content: message.html },
        toRecipients: dest(message.a), ccRecipients: dest(message.cc),
        attachments: (message.pieces || []).map(function (p) {
          return { '@odata.type': '#microsoft.graph.fileAttachment', name: p.nom, contentType: p.type || 'application/octet-stream', contentBytes: base64(p.contenu) };
        }) } })
    });
    if (r.status === 401) { var e2 = new Error('microsoft'); e2.code = 'microsoft'; throw e2; }
    if (!r.ok) { var t = ''; try { t = (await r.json()).error.message; } catch (x) { /* illisible */ } throw new Error('Outlook a refusé l\'envoi : ' + (t || r.status)); }
    var moi = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', { headers: { Authorization: 'Bearer ' + jeton } });
    var m = moi.ok ? await moi.json() : {};
    return { expediteur: m.mail || m.userPrincipalName || '' };
  }

  window.CRM = {
    connexionMicrosoft: connexionMicrosoft, jetonGraph: jetonGraph, envoyerOutlook: envoyerOutlook,
    db: db, racine: racine, acces: acces, esc: esc, n0: n0, eur: eur, dateFr: dateFr,
    LIBELLES: LIBELLES, setStatus: setStatus, errText: errText, MENU: MENU,
    listes: listes, libelle: libelle, options: options, nomComplet: nomComplet, tableau: tableau, delai: delai
  };
})();

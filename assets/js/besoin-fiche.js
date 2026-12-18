// Fiche besoin : état et commercial (deux champs distincts), détail, matching IA rattaché, suivi, historique.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc, COM = window.COM, R = window.RenduMatching;
  var $ = function (id) { return document.getElementById(id); };
  var id = Number(new URLSearchParams(location.search).get('id'));
  var besoin = null, profils = {}, idCompte = null;
  var TEXTES = ['titre', 'type_affaire', 'origine', 'lieu', 'teletravail', 'date_debut', 'date_reponse', 'motif_perte', 'description'];
  var NOMBRES = ['nb_consultants', 'duree_mois', 'tjm_min', 'tjm', 'probabilite', 'marge_estimee'];
  var TYPES = ['rdv_suivi', 'appel', 'email', 'presentation_client', 'note', 'rappel', 'tache'];

  function entete() {
    document.title = besoin.titre + ' — CRM Harington';
    $('titre').textContent = besoin.titre;
    var c = besoin.compte, ct = besoin.contact;
    $('sous-titre').innerHTML = esc(besoin.reference || '') + ' · ' + (c ? '<a href="../comptes/fiche.html?id=' + c.id + '">' + esc(c.nom) + '</a>' : '—') +
      (ct ? ' · ' + esc(C.nomComplet(ct)) + (ct.email ? ' (<a href="mailto:' + esc(ct.email) + '">' + esc(ct.email) + '</a>)' : '') : '') +
      (besoin.demarrage_asap ? ' · démarrage ASAP' : besoin.date_debut ? ' · début ' + C.dateFr(besoin.date_debut) : '');
    $('etape').value = besoin.etape;
    $('proprietaire').value = besoin.proprietaire_id || '';
  }

  async function contacts(choisi) {
    var cid = idCompte();
    var r = cid ? await db.from('contacts').select('id, prenom, nom').eq('compte_id', cid).order('nom') : { data: [] };
    $('form-besoin').elements.contact_id.innerHTML = '<option value="">—</option>' + (r.data || []).map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === choisi ? ' selected' : '') + '>' + esc(C.nomComplet(c)) + '</option>';
    }).join('');
  }

  function remplir() {
    var f = $('form-besoin');
    TEXTES.forEach(function (k) { f.elements[k].value = besoin[k] == null ? '' : besoin[k]; });
    NOMBRES.forEach(function (k) { f.elements[k].value = besoin[k] == null ? '' : besoin[k]; });
    f.elements.competences.value = (besoin.competences || []).join(', ');
    f.elements.demarrage_asap.checked = !!besoin.demarrage_asap;
    f.elements.compte.value = besoin.compte ? besoin.compte.nom : '';
  }

  async function recharger() {
    var r = await db.from('opportunites').select('*, compte:comptes(id, nom), contact:contacts(id, prenom, nom, email)').eq('id', id).maybeSingle();
    besoin = r.data;
    return besoin;
  }

  // Texte envoyé au matching : la description si elle existe, sinon les champs structurés
  function texteBesoin() {
    var b = besoin;
    var morceaux = [b.titre, b.description,
      (b.competences || []).length ? 'Compétences : ' + b.competences.join(', ') : null,
      b.lieu ? 'Lieu : ' + b.lieu : null, b.teletravail ? 'Télétravail : ' + b.teletravail : null,
      b.demarrage_asap ? 'Démarrage ASAP' : b.date_debut ? 'Démarrage : ' + b.date_debut : null,
      b.duree_mois ? 'Durée : ' + b.duree_mois + ' mois' : null, b.tjm ? 'TJM max : ' + b.tjm + ' €' : null,
      b.compte ? 'Client : ' + b.compte.nom : null];
    return morceaux.filter(Boolean).join('\n');
  }

  async function lancerMatching() {
    var st = $('status-matching'), b = $('matcher');
    b.disabled = true; $('analyse').innerHTML = ''; $('resultats').innerHTML = '';
    C.setStatus(st, "L'IA cherche et classe les profils… (20 à 40 secondes)");
    var debut = Date.now();
    var r = await db.functions.invoke('matcher', { body: { besoin: texteBesoin(), opportunite_id: id, nombre: 10,
      disponibilites: $('dispo').value ? $('dispo').value.split(',') : null } });
    b.disabled = false;
    if (r.error) {
      var msg = r.error.message;
      try { var corps = await r.error.context.json(); if (corps && corps.erreur) msg = corps.erreur; } catch (x) { /* illisible */ }
      C.setStatus(st, msg, 'error'); return;
    }
    var d = r.data;
    C.setStatus(st, d.resultats.length + ' profil(s) classé(s) parmi ' + d.examines + ' examinés, en ' + Math.round((Date.now() - debut) / 1000) + ' s.', 'ok');
    $('analyse').innerHTML = R.analyse(d.analyse, d.sens ? 'Recherche par le sens et par mots-clés.' : 'Recherche par mots-clés élargis.');
    $('resultats').innerHTML = R.resultats(d.resultats, d.conseil);
    precedents();
  }

  async function precedents() {
    var r = await db.from('matchings').select('id, le, resultats').eq('opportunite_id', id).order('le', { ascending: false }).limit(10);
    var l = r.data || [];
    $('matchings-precedents').innerHTML = l.length ? 'Recherches précédentes : ' + l.map(function (m) {
      return '<a href="#" data-m="' + m.id + '">' + new Date(m.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) + '</a>';
    }).join(' · ') : '';
  }

  async function actions() {
    var r = await db.from('activites').select('id, type, sujet, compte_rendu, date_activite, auteur:profils!activites_auteur_id_fkey(prenom, nom, email)')
      .eq('opportunite_id', id).order('date_activite', { ascending: false });
    var l = r.data || [];
    $('liste-actions').innerHTML = l.length ? l.map(function (x) {
      return '<div class="item"><strong>' + esc(C.LIBELLES.activite[x.type] || x.type) + ' — ' + esc(x.sujet) + '</strong><span class="meta">' +
        new Date(x.date_activite).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) + ' · ' + esc(C.nomComplet(x.auteur)) + '</span>' +
        (x.compte_rendu ? '<p>' + esc(x.compte_rendu) + '</p>' : '') + '</div>';
    }).join('') : '<p class="muted">Aucune action.</p>';
  }

  async function historique() {
    var r = await db.from('besoin_etats').select('etape, le, par').eq('opportunite_id', id).order('le', { ascending: false });
    $('historique').innerHTML = (r.data || []).map(function (x) {
      return '<div class="item"><strong>' + esc(C.libelle('etat_besoin', x.etape)) + '</strong><span class="meta">' +
        new Date(x.le).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) + ' · ' + esc(profils[x.par] || '—') + '</span></div>';
    }).join('') || '<p class="muted">Aucun historique.</p>';
  }

  C.acces('besoins/fiche.html').then(async function () {
    if (!id || !(await C.listes()) || !(await recharger())) {
      document.querySelector('main').innerHTML = '<div class="bandeau">Besoin introuvable.</div>'; return;
    }
    var p = await db.from('profils').select('id, prenom, nom, email').eq('actif', true);
    (p.data || []).forEach(function (x) { profils[x.id] = C.nomComplet(x); });
    $('etape').innerHTML = C.options('etat_besoin');
    $('proprietaire').innerHTML = (p.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>'; }).join('');
    var f = $('form-besoin');
    f.elements.type_affaire.innerHTML = C.options('type_besoin', null, '—');
    f.elements.origine.innerHTML = C.options('origine_besoin', null, '—');
    idCompte = await COM.champCompte(f.elements.compte, $('dl-comptes'));
    entete(); remplir();
    await contacts(besoin.contact_id);
    precedents(); actions(); historique();

    // Dernier matching déjà fait, s'il existe
    var dernier = await db.from('matchings').select('analyse_besoin, resultats, le').eq('opportunite_id', id).order('le', { ascending: false }).limit(1);
    if (dernier.data && dernier.data[0]) {
      var m = dernier.data[0];
      $('analyse').innerHTML = R.analyse(m.analyse_besoin, 'Dernière recherche : ' + new Date(m.le).toLocaleString('fr-FR') + '. Relancez pour tenir compte des nouveaux candidats.');
      $('resultats').innerHTML = R.resultats((m.resultats || {}).resultats, (m.resultats || {}).conseil);
    } else if (new URLSearchParams(location.search).get('matcher')) {
      history.replaceState(null, '', location.pathname + '?id=' + id);
      lancerMatching();
    }

    var stE = $('status-entete');
    $('etape').addEventListener('change', async function () {
      var u = await db.from('opportunites').update({ etape: this.value }).eq('id', id);
      if (u.error) { C.setStatus(stE, C.errText(u.error), 'error'); this.value = besoin.etape; return; }
      besoin.etape = this.value; C.setStatus(stE, 'État : ' + C.libelle('etat_besoin', this.value) + '.', 'ok'); historique();
    });
    $('proprietaire').addEventListener('change', async function () {
      var u = await db.from('opportunites').update({ proprietaire_id: this.value }).eq('id', id);
      if (u.error) { C.setStatus(stE, C.errText(u.error), 'error'); this.value = besoin.proprietaire_id; return; }
      besoin.proprietaire_id = this.value; C.setStatus(stE, 'Commercial mis à jour.', 'ok');
    });
    $('matcher').addEventListener('click', lancerMatching);
    $('matchings-precedents').addEventListener('click', async function (e) {
      var a = e.target.closest('[data-m]'); if (!a) return;
      e.preventDefault();
      var r = await db.from('matchings').select('analyse_besoin, resultats, le').eq('id', Number(a.dataset.m)).single();
      $('analyse').innerHTML = R.analyse(r.data.analyse_besoin, 'Recherche du ' + new Date(r.data.le).toLocaleString('fr-FR') + '.');
      $('resultats').innerHTML = R.resultats((r.data.resultats || {}).resultats, (r.data.resultats || {}).conseil);
    });

    f.elements.compte.addEventListener('change', function () { contacts(); });
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var st = f.querySelector('.status'), maj = {};
      TEXTES.forEach(function (k) { maj[k] = f.elements[k].value.trim() || null; });
      NOMBRES.forEach(function (k) { maj[k] = f.elements[k].value === '' ? null : Number(f.elements[k].value); });
      maj.competences = C.tableau(f.elements.competences.value);
      maj.demarrage_asap = f.elements.demarrage_asap.checked;
      maj.contact_id = f.elements.contact_id.value ? Number(f.elements.contact_id.value) : null;
      if (!maj.titre) { C.setStatus(st, "L'intitulé est obligatoire.", 'error'); return; }
      var cid = idCompte();
      try {
        if (!cid) {
          if (!confirm('La société « ' + f.elements.compte.value.trim() + ' » n\'existe pas. La créer ?')) return;
          cid = (await COM.creerCompte(f.elements.compte.value)).id;
        }
        maj.compte_id = cid;
        var u = await db.from('opportunites').update(maj).eq('id', id);
        if (u.error) throw u.error;
        await recharger(); entete();
        C.setStatus(st, 'Besoin enregistré.', 'ok');
      } catch (err) { C.setStatus(st, C.errText(err), 'error'); }
    });

    var fa = $('form-action');
    fa.elements.type.innerHTML = TYPES.map(function (k) { return '<option value="' + k + '">' + esc(C.LIBELLES.activite[k]) + '</option>'; }).join('');
    fa.elements.date_activite.value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    fa.addEventListener('submit', async function (e) {
      e.preventDefault();
      var d = new FormData(fa), st = fa.querySelector('.status');
      if (!(d.get('sujet') || '').trim()) { C.setStatus(st, 'Le sujet est obligatoire.', 'error'); return; }
      var ins = await db.from('activites').insert({ opportunite_id: id, compte_id: besoin.compte_id, contact_id: besoin.contact_id,
        type: d.get('type'), sujet: d.get('sujet').trim(), compte_rendu: (d.get('compte_rendu') || '').trim() || null, fait: true,
        date_activite: d.get('date_activite') ? new Date(d.get('date_activite')).toISOString() : new Date().toISOString() });
      if (ins.error) { C.setStatus(st, C.errText(ins.error), 'error'); return; }
      fa.elements.sujet.value = ''; fa.elements.compte_rendu.value = '';
      C.setStatus(st, 'Ajouté.', 'ok'); actions();
    });
  }).catch(function () { /* message déjà affiché */ });
})();

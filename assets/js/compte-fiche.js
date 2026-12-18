// Fiche compte : informations, contacts, besoins, suivi commercial.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc, COM = window.COM;
  var $ = function (id) { return document.getElementById(id); };
  var id = Number(new URLSearchParams(location.search).get('id'));
  var compte = null, contacts = [], profils = {};
  var CHAMPS = ['nom', 'statut', 'proprietaire_id', 'groupe', 'secteur', 'siren', 'site_web', 'telephone', 'adresse', 'code_postal', 'ville', 'pays', 'agence', 'notes'];
  var TYPES = ['rdv_decouverte', 'rdv_suivi', 'rdv_autre', 'appel', 'email', 'linkedin', 'note', 'rappel', 'tache'];

  function entete() {
    document.title = compte.nom + ' — CRM Harington';
    $('nom').innerHTML = esc(compte.nom) + ' ' + COM.badgeStatut(compte.statut);
    $('sous-titre').textContent = [compte.secteur, compte.ville, profils[compte.proprietaire_id] ? 'suivi par ' + profils[compte.proprietaire_id] : null].filter(Boolean).join(' · ');
  }

  async function chargerContacts() {
    var r = await db.from('contacts').select('*').eq('compte_id', id).order('nom');
    contacts = r.data || [];
    $('liste-contacts').innerHTML = contacts.length ? '<table><thead><tr><th>Contact</th><th class="texte">Fonction</th><th class="texte">Coordonnées</th><th></th></tr></thead><tbody>' +
      contacts.map(function (c) {
        return '<tr><td class="texte"><strong>' + esc(C.nomComplet(c)) + '</strong><br>' + COM.badgeStatut(c.statut) + '</td><td class="texte">' +
          esc([c.fonction, c.service].filter(Boolean).join(' · ') || '—') + '</td><td class="texte small">' +
          (c.email ? '<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a><br>' : '') + esc([c.telephone, c.mobile].filter(Boolean).join(' · ')) +
          '</td><td><button class="bouton secondaire" type="button" data-contact="' + c.id + '">Modifier</button></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">Aucun contact.</p>';
    $('form-action').elements.contact_id.innerHTML = '<option value="">—</option>' + contacts.map(function (c) { return '<option value="' + c.id + '">' + esc(C.nomComplet(c)) + '</option>'; }).join('');
  }

  async function chargerBesoins() {
    var r = await db.from('opportunites').select('id, reference, titre, etape, date_debut, demarrage_asap, contact:contacts(prenom, nom)').eq('compte_id', id).order('cree_le', { ascending: false });
    var l = r.data || [];
    $('liste-besoins').innerHTML = l.length ? '<table><thead><tr><th>Besoin</th><th class="texte">État</th><th class="texte">Contact</th></tr></thead><tbody>' +
      l.map(function (b) {
        return '<tr class="lien" data-besoin="' + b.id + '"><td class="texte"><a href="../besoins/fiche.html?id=' + b.id + '"><strong>' + esc(b.titre) + '</strong></a><br><span class="muted small">' +
          esc(b.reference || '') + (b.demarrage_asap ? ' · ASAP' : b.date_debut ? ' · début ' + C.dateFr(b.date_debut) : '') + '</span></td><td class="texte">' +
          COM.badgeEtat(b.etape) + '</td><td class="texte">' + esc(b.contact ? C.nomComplet(b.contact) : '—') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">Aucun besoin.</p>';
  }

  async function chargerActions() {
    var r = await db.from('activites').select('id, type, sujet, compte_rendu, date_activite, contact:contacts(prenom, nom), auteur:profils!activites_auteur_id_fkey(prenom, nom, email)')
      .eq('compte_id', id).order('date_activite', { ascending: false }).limit(100);
    var l = r.data || [];
    $('liste-actions').innerHTML = l.length ? l.map(function (x) {
      return '<div class="item"><strong>' + esc(C.LIBELLES.activite[x.type] || x.type) + ' — ' + esc(x.sujet) + '</strong><span class="meta">' +
        new Date(x.date_activite).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) + ' · ' + esc(C.nomComplet(x.auteur)) +
        (x.contact ? ' · avec ' + esc(C.nomComplet(x.contact)) : '') + '</span>' + (x.compte_rendu ? '<p>' + esc(x.compte_rendu) + '</p>' : '') + '</div>';
    }).join('') : '<p class="muted">Aucune action.</p>';
  }

  C.acces('comptes/fiche.html').then(async function (acc) {
    await C.listes();
    var r = await db.from('comptes').select('*').eq('id', id).maybeSingle();
    if (!r.data) { document.querySelector('main').innerHTML = '<div class="bandeau">Compte introuvable.</div>'; return; }
    compte = r.data;
    var p = await db.from('profils').select('id, prenom, nom, email').eq('actif', true);
    (p.data || []).forEach(function (x) { profils[x.id] = C.nomComplet(x); });
    var f = $('form-compte');
    f.elements.statut.innerHTML = C.options('statut_compte');
    f.elements.proprietaire_id.insertAdjacentHTML('beforeend', (p.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>'; }).join(''));
    CHAMPS.forEach(function (k) { f.elements[k].value = compte[k] == null ? '' : compte[k]; });
    entete();
    $('nouveau-besoin').href = '../besoins/index.html?nouveau=1&compte=' + id;
    chargerContacts(); chargerBesoins(); chargerActions();

    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var st = f.querySelector('.status'), maj = {};
      CHAMPS.forEach(function (k) { maj[k] = f.elements[k].value.trim() || null; });
      if (!maj.nom) { C.setStatus(st, 'Le nom est obligatoire.', 'error'); return; }
      if (maj.siren && !/^[0-9]{9}$/.test(maj.siren)) { C.setStatus(st, 'Le SIREN doit comporter 9 chiffres.', 'error'); return; }
      var u = await db.from('comptes').update(maj).eq('id', id).select().single();
      if (u.error) { C.setStatus(st, C.errText(u.error), 'error'); return; }
      compte = u.data; entete(); C.setStatus(st, 'Compte enregistré.', 'ok');
    });

    $('nouveau-contact').addEventListener('click', function () { COM.dialogueContact(null, compte, chargerContacts); });
    $('liste-contacts').addEventListener('click', function (e) {
      var b = e.target.closest('[data-contact]'); if (!b) return;
      var c = contacts.find(function (x) { return x.id === Number(b.dataset.contact); });
      COM.dialogueContact(c, compte, chargerContacts);
    });
    $('liste-besoins').addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-besoin]');
      if (tr && !e.target.closest('a')) location.href = '../besoins/fiche.html?id=' + tr.dataset.besoin;
    });

    var fa = $('form-action');
    fa.elements.type.innerHTML = TYPES.map(function (k) { return '<option value="' + k + '">' + esc(C.LIBELLES.activite[k]) + '</option>'; }).join('');
    fa.elements.date_activite.value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    fa.addEventListener('submit', async function (e) {
      e.preventDefault();
      var d = new FormData(fa), st = fa.querySelector('.status');
      if (!(d.get('sujet') || '').trim()) { C.setStatus(st, 'Le sujet est obligatoire.', 'error'); return; }
      var ins = await db.from('activites').insert({ compte_id: id, contact_id: d.get('contact_id') ? Number(d.get('contact_id')) : null,
        type: d.get('type'), sujet: d.get('sujet').trim(), compte_rendu: (d.get('compte_rendu') || '').trim() || null, fait: true,
        date_activite: d.get('date_activite') ? new Date(d.get('date_activite')).toISOString() : new Date().toISOString() });
      if (ins.error) { C.setStatus(st, C.errText(ins.error), 'error'); return; }
      fa.elements.sujet.value = ''; fa.elements.compte_rendu.value = '';
      C.setStatus(st, 'Ajouté.', 'ok'); chargerActions();
    });
  }).catch(function () { /* message déjà affiché */ });
})();

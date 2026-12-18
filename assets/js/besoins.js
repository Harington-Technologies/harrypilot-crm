// Besoins : liste (ouverts par défaut), création avec pré-remplissage par l'IA depuis l'e-mail du client.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc, COM = window.COM;
  var $ = function (id) { return document.getElementById(id); };
  var besoins = [], profils = {}, minuteur = null, idCompte = null, analyseIA = null;

  function normal(t) { return (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

  function afficher() {
    var q = normal($('q').value.trim()), et = $('f-etat').value, pr = $('f-proprietaire').value;
    var vus = besoins.filter(function (b) {
      var okEtat = !et || (et === 'ouverts' ? COM.ETATS_OUVERTS.indexOf(b.etape) >= 0 : b.etape === et);
      return okEtat && (!pr || b.proprietaire_id === pr) &&
        (!q || [b.titre, b.reference, b.compte && b.compte.nom, (b.competences || []).join(' '), b.lieu].some(function (v) { return normal(v).indexOf(q) >= 0; }));
    });
    $('total').textContent = '(' + C.n0(vus.length) + ')';
    if (!vus.length) { $('liste').innerHTML = '<p class="muted">Aucun besoin.</p>'; return; }
    $('liste').innerHTML = '<table><thead><tr><th>Besoin</th><th class="texte">Client</th><th class="texte">État</th><th class="texte">Démarrage</th>' +
      '<th>TJM</th><th class="texte">Commercial</th><th>Créé le</th></tr></thead><tbody>' +
      vus.slice(0, 500).map(function (b) {
        var tjm = b.tjm_min && b.tjm ? C.n0(b.tjm_min) + '–' + C.n0(b.tjm) + ' €' : b.tjm ? '≤ ' + C.n0(b.tjm) + ' €' : '—';
        return '<tr class="lien" data-id="' + b.id + '"><td class="texte"><a href="fiche.html?id=' + b.id + '"><strong>' + esc(b.titre) + '</strong></a><br><span class="muted small">' +
          esc(b.reference || '') + (b.lieu ? ' · ' + esc(b.lieu) : '') + '</span></td><td class="texte">' + (b.compte ? esc(b.compte.nom) : '—') +
          (b.contact ? '<br><span class="muted small">' + esc(C.nomComplet(b.contact)) + '</span>' : '') + '</td><td class="texte">' + COM.badgeEtat(b.etape) +
          '</td><td class="texte">' + (b.demarrage_asap ? 'ASAP' : b.date_debut ? C.dateFr(b.date_debut) : '—') + '</td><td>' + tjm + '</td><td class="texte">' +
          esc(profils[b.proprietaire_id] || '—') + '</td><td>' + C.dateFr(b.cree_le) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  async function charger() {
    var r = await db.from('opportunites').select('id, reference, titre, etape, lieu, competences, date_debut, demarrage_asap, tjm, tjm_min, proprietaire_id, cree_le, compte:comptes(id, nom), contact:contacts(prenom, nom)')
      .order('cree_le', { ascending: false }).limit(5000);
    if (r.error) { $('liste').innerHTML = '<p class="status is-error">' + esc(C.errText(r.error)) + '</p>'; return; }
    besoins = r.data || [];
    afficher();
  }

  // ---------- Création ----------
  async function contactsDuCompte(choisi) {
    var f = $('form-besoin'), cid = idCompte && idCompte();
    var sel = f.elements.contact_id;
    if (!cid) { sel.innerHTML = '<option value="">— choisissez d\'abord la société —</option>'; return []; }
    var r = await db.from('contacts').select('id, prenom, nom, email').eq('compte_id', cid).order('nom');
    sel.innerHTML = '<option value="">—</option>' + (r.data || []).map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === choisi ? ' selected' : '') + '>' + esc(C.nomComplet(c)) + '</option>';
    }).join('') + '<option value="nouveau">+ Nouveau contact…</option>';
    return r.data || [];
  }

  async function ouvrirCreation(compteId) {
    var f = $('form-besoin'), st = f.querySelector('.status');
    f.reset(); analyseIA = null; C.setStatus(st, ''); C.setStatus($('status-ia'), ''); $('info-contact').textContent = '';
    f.elements.etape.value = 'en_cours'; f.elements.type_affaire.value = 'regie';
    if (compteId) {
      var c = (await COM.comptes()).find(function (x) { return x.id === Number(compteId); });
      if (c) f.elements.compte.value = c.nom;
    }
    await contactsDuCompte();
    $('dlg-besoin').showModal();
  }

  async function preremplir() {
    var f = $('form-besoin'), st = $('status-ia'), texte = f.elements.texte.value.trim();
    if (texte.length < 20) { C.setStatus(st, 'Collez le texte du besoin.', 'error'); return; }
    var b = $('preremplir'); b.disabled = true;
    C.setStatus(st, "L'IA lit le besoin… (10 à 20 secondes)");
    var r = await db.functions.invoke('matcher', { body: { besoin: texte, analyse_seule: true } });
    b.disabled = false;
    if (r.error) {
      var msg = r.error.message;
      try { var corps = await r.error.context.json(); if (corps && corps.erreur) msg = corps.erreur; } catch (x) { /* illisible */ }
      C.setStatus(st, msg, 'error'); return;
    }
    var a = r.data.analyse; analyseIA = a;
    f.elements.titre.value = a.titre || '';
    f.elements.lieu.value = a.lieu || '';
    f.elements.teletravail.value = a.teletravail || '';
    if (a.type_affaire) f.elements.type_affaire.value = a.type_affaire;
    if (a.tjm_max) f.elements.tjm.value = a.tjm_max;
    if (a.tjm_min) f.elements.tjm_min.value = a.tjm_min;
    if (a.duree_mois) f.elements.duree_mois.value = a.duree_mois;
    if (/^\d{4}-\d{2}-\d{2}$/.test(a.date_debut || '')) f.elements.date_debut.value = a.date_debut;
    f.elements.demarrage_asap.checked = /immediat|asap/i.test(a.demarrage || '');
    f.elements.competences.value = (a.competences_indispensables || []).concat(a.competences_souhaitees || []).join(', ');
    f.elements.description.value = texte;
    // Société et contact repérés dans le texte
    var info = [];
    if (a.entreprise && !f.elements.compte.value) {
      var c = (await COM.comptes()).find(function (x) { return x.nom.toLowerCase() === a.entreprise.toLowerCase(); });
      f.elements.compte.value = c ? c.nom : a.entreprise;
      if (!c) info.push('Société « ' + a.entreprise + ' » absente de la base : elle sera créée.');
    }
    var liste = await contactsDuCompte();
    if (a.contact_nom || a.contact_email) {
      var trouve = liste.find(function (x) { return (a.contact_email && x.email === a.contact_email.toLowerCase()) ||
        normal(C.nomComplet(x)) === normal(a.contact_nom); });
      if (trouve) f.elements.contact_id.value = trouve.id;
      else info.push('Contact repéré : ' + [a.contact_nom, a.contact_email, a.contact_telephone].filter(Boolean).join(' · ') + ' — il sera créé.');
    }
    $('info-contact').textContent = info.join(' ');
    C.setStatus(st, 'Formulaire rempli : vérifiez et complétez.', 'ok');
    $('bloc-ia').open = false;
  }

  async function creer(e, acc) {
    e.preventDefault();
    var f = $('form-besoin'), st = f.querySelector('.status'), d = new FormData(f);
    var titre = (d.get('titre') || '').trim(), nomCompte = (d.get('compte') || '').trim();
    if (!titre) { C.setStatus(st, "L'intitulé est obligatoire.", 'error'); return; }
    if (!nomCompte) { C.setStatus(st, 'La société cliente est obligatoire.', 'error'); return; }
    var b = f.querySelector('[type=submit]'); b.disabled = true;
    try {
      C.setStatus(st, 'Création…');
      var cid = idCompte();
      if (!cid) cid = (await COM.creerCompte(nomCompte)).id;
      var contactId = d.get('contact_id') && d.get('contact_id') !== 'nouveau' ? Number(d.get('contact_id')) : null;
      // Contact repéré par l'IA et absent de la base : on le crée
      if (!contactId && analyseIA && (analyseIA.contact_nom || analyseIA.contact_email)) {
        var morceaux = (analyseIA.contact_nom || '').trim().split(/\s+/);
        var nouveau = await db.from('contacts').insert({ compte_id: cid, prenom: morceaux.length > 1 ? morceaux.slice(0, -1).join(' ') : null,
          nom: morceaux.length ? morceaux[morceaux.length - 1] || 'À compléter' : 'À compléter',
          email: (analyseIA.contact_email || '').toLowerCase() || null, telephone: analyseIA.contact_telephone || null, statut: 'client' }).select('id').single();
        if (!nouveau.error) contactId = nouveau.data.id;
      }
      var num = function (k) { return d.get(k) === '' || d.get(k) == null ? null : Number(d.get(k)); };
      var ligne = {
        compte_id: cid, contact_id: contactId, titre: titre, etape: d.get('etape'), type_affaire: d.get('type_affaire') || null,
        origine: d.get('origine') || null, lieu: (d.get('lieu') || '').trim() || null, teletravail: (d.get('teletravail') || '').trim() || null,
        nb_consultants: num('nb_consultants'), date_debut: d.get('date_debut') || null, demarrage_asap: !!d.get('demarrage_asap'),
        duree_mois: num('duree_mois'), tjm_min: num('tjm_min'), tjm: num('tjm'), date_reponse: d.get('date_reponse') || null,
        competences: C.tableau(d.get('competences')), description: (d.get('description') || '').trim() || null,
        analyse_ia: analyseIA, proprietaire_id: acc.profil.id
      };
      var r = await db.from('opportunites').insert(ligne).select('id').single();
      if (r.error) throw r.error;
      location.href = 'fiche.html?id=' + r.data.id + (analyseIA ? '&matcher=1' : '');
    } catch (err) { C.setStatus(st, C.errText(err), 'error'); b.disabled = false; }
  }

  C.acces('besoins/index.html').then(async function (acc) {
    await C.listes();
    $('f-etat').innerHTML = '<option value="ouverts">Ouverts</option><option value="">Tous</option>' + C.options('etat_besoin');
    var p = await db.from('profils').select('id, prenom, nom, email').eq('actif', true);
    (p.data || []).forEach(function (x) { profils[x.id] = C.nomComplet(x); });
    $('f-proprietaire').insertAdjacentHTML('beforeend', (p.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>'; }).join(''));
    charger();
    $('q').addEventListener('input', function () { clearTimeout(minuteur); minuteur = setTimeout(afficher, 200); });
    $('f-etat').addEventListener('change', afficher);
    $('f-proprietaire').addEventListener('change', afficher);
    $('liste').addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-id]');
      if (tr && !e.target.closest('a')) location.href = 'fiche.html?id=' + tr.dataset.id;
    });

    var f = $('form-besoin');
    f.elements.type_affaire.innerHTML = C.options('type_besoin');
    f.elements.etape.innerHTML = C.options('etat_besoin', 'en_cours');
    f.elements.origine.innerHTML = C.options('origine_besoin', null, '—');
    idCompte = await COM.champCompte(f.elements.compte, $('dl-comptes'));
    f.elements.compte.addEventListener('change', function () { contactsDuCompte(); });
    f.elements.contact_id.addEventListener('change', async function () {
      if (this.value !== 'nouveau') return;
      var cid = idCompte();
      if (!cid) { cid = (await COM.creerCompte(f.elements.compte.value)).id; idCompte = await COM.champCompte(f.elements.compte, $('dl-comptes')); }
      var compte = { id: cid, nom: f.elements.compte.value };
      COM.dialogueContact(null, compte, function (c) { contactsDuCompte(c.id); });
    });
    $('nouveau').addEventListener('click', function () { ouvrirCreation(); });
    $('annuler').addEventListener('click', function () { $('dlg-besoin').close(); });
    $('preremplir').addEventListener('click', preremplir);
    f.addEventListener('submit', function (e) { creer(e, acc); });

    var prm = new URLSearchParams(location.search);
    if (prm.get('nouveau')) { history.replaceState(null, '', location.pathname); ouvrirCreation(prm.get('compte')); }
  }).catch(function () { /* message déjà affiché */ });
})();

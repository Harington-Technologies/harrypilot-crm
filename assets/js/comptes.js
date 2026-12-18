// Comptes : liste filtrable (statut, commercial, recherche), nombre de contacts et de besoins ouverts, création.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc, COM = window.COM;
  var $ = function (id) { return document.getElementById(id); };
  var comptes = [], profils = {}, minuteur = null;

  function normal(t) { return (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

  function afficher() {
    var q = normal($('q').value.trim()), st = $('f-statut').value, pr = $('f-proprietaire').value;
    var vus = comptes.filter(function (c) {
      return (!st || c.statut === st) && (!pr || c.proprietaire_id === pr) &&
        (!q || [c.nom, c.ville, c.secteur, c.groupe].some(function (v) { return normal(v).indexOf(q) >= 0; }));
    });
    $('total').textContent = '(' + C.n0(vus.length) + ')';
    if (!vus.length) { $('liste').innerHTML = '<p class="muted">Aucun compte.</p>'; return; }
    $('liste').innerHTML = '<table><thead><tr><th>Société</th><th class="texte">Statut</th><th class="texte">Secteur</th><th class="texte">Ville</th>' +
      '<th>Contacts</th><th>Besoins ouverts</th><th class="texte">Commercial</th></tr></thead><tbody>' +
      vus.slice(0, 500).map(function (c) {
        var ouverts = (c.opportunites || []).filter(function (o) { return COM.ETATS_OUVERTS.indexOf(o.etape) >= 0; }).length;
        return '<tr class="lien" data-id="' + c.id + '"><td class="texte"><a href="fiche.html?id=' + c.id + '"><strong>' + esc(c.nom) + '</strong></a>' +
          (c.groupe ? '<br><span class="muted small">' + esc(c.groupe) + '</span>' : '') + '</td><td class="texte">' + COM.badgeStatut(c.statut) +
          '</td><td class="texte">' + esc(c.secteur || '—') + '</td><td class="texte">' + esc(c.ville || '—') + '</td><td>' +
          ((c.contacts && c.contacts[0] && c.contacts[0].count) || 0) + '</td><td>' + (ouverts || '—') + '</td><td class="texte">' +
          esc(profils[c.proprietaire_id] || '—') + '</td></tr>';
      }).join('') + '</tbody></table>' + (vus.length > 500 ? '<p class="muted small">500 premiers affichés : affinez la recherche.</p>' : '');
  }

  async function charger() {
    var r = await db.from('comptes').select('id, nom, statut, secteur, ville, groupe, proprietaire_id, contacts(count), opportunites(etape)').order('nom').limit(10000);
    if (r.error) { $('liste').innerHTML = '<p class="status is-error">' + esc(C.errText(r.error)) + '</p>'; return; }
    comptes = r.data || [];
    afficher();
  }

  C.acces('comptes/index.html').then(async function () {
    await C.listes();
    $('f-statut').innerHTML = C.options('statut_compte', null, 'Tous');
    var p = await db.from('profils').select('id, prenom, nom, email').eq('actif', true);
    (p.data || []).forEach(function (x) { profils[x.id] = C.nomComplet(x); });
    $('f-proprietaire').insertAdjacentHTML('beforeend', (p.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>'; }).join(''));
    charger();
    $('q').addEventListener('input', function () { clearTimeout(minuteur); minuteur = setTimeout(afficher, 200); });
    $('f-statut').addEventListener('change', afficher);
    $('f-proprietaire').addEventListener('change', afficher);
    $('liste').addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-id]');
      if (tr && !e.target.closest('a')) location.href = 'fiche.html?id=' + tr.dataset.id;
    });

    var dlg = $('dlg-compte'), f = dlg.querySelector('form'), st = f.querySelector('.status');
    f.elements.statut.innerHTML = C.options('statut_compte', 'prospect');
    $('nouveau').addEventListener('click', function () { f.reset(); f.elements.statut.value = 'prospect'; C.setStatus(st, ''); dlg.showModal(); });
    $('annuler').addEventListener('click', function () { dlg.close(); });
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var d = new FormData(f), ligne = { nom: (d.get('nom') || '').trim(), statut: d.get('statut') };
      ['secteur', 'ville', 'siren', 'site_web'].forEach(function (k) { var v = (d.get(k) || '').trim(); if (v) ligne[k] = v; });
      if (!ligne.nom) { C.setStatus(st, 'Le nom est obligatoire.', 'error'); return; }
      if (ligne.siren && !/^[0-9]{9}$/.test(ligne.siren)) { C.setStatus(st, 'Le SIREN doit comporter 9 chiffres.', 'error'); return; }
      var r = await db.from('comptes').insert(ligne).select('id').single();
      if (r.error) { C.setStatus(st, C.errText(r.error), 'error'); return; }
      location.href = 'fiche.html?id=' + r.data.id;
    });
  }).catch(function () { /* message déjà affiché */ });
})();

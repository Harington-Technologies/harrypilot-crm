// Page Comptes : liste filtrable et création d'un compte.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc;
  var comptes = [];

  var optionsStatut = Object.keys(C.LIBELLES.statut).map(function (k) {
    return '<option value="' + k + '">' + esc(C.LIBELLES.statut[k]) + '</option>';
  }).join('');
  document.querySelector('#form-compte [name=statut]').innerHTML = optionsStatut;
  document.getElementById('filtre-statut').insertAdjacentHTML('beforeend', optionsStatut);

  function afficher() {
    var q = document.getElementById('recherche').value.trim().toLowerCase();
    var st = document.getElementById('filtre-statut').value;
    var vus = comptes.filter(function (c) {
      return (!st || c.statut === st) &&
        (!q || [c.nom, c.ville, c.secteur].some(function (v) { return (v || '').toLowerCase().indexOf(q) >= 0; }));
    });
    document.getElementById('titre-liste').textContent = vus.length + ' compte' + (vus.length > 1 ? 's' : '');
    if (!vus.length) { document.getElementById('liste').innerHTML = '<p class="muted">Aucun compte.</p>'; return; }
    document.getElementById('liste').innerHTML = '<table><thead><tr><th>Société</th><th class="texte">Statut</th><th class="texte">Secteur</th>' +
      '<th class="texte">Ville</th><th class="texte">Propriétaire</th><th>Modifié le</th></tr></thead><tbody>' +
      vus.map(function (c) {
        var p = c.proprietaire || {};
        return '<tr><td><strong>' + esc(c.nom) + '</strong></td><td class="texte"><span class="badge ' + esc(c.statut) + '">' +
          esc(C.LIBELLES.statut[c.statut]) + '</span></td><td class="texte">' + esc(c.secteur || '—') + '</td><td class="texte">' +
          esc(c.ville || '—') + '</td><td class="texte">' + esc([p.prenom, p.nom].filter(Boolean).join(' ') || p.email || '—') +
          '</td><td>' + C.dateFr(c.modifie_le) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  async function charger() {
    var r = await db.from('comptes')
      .select('id, nom, statut, secteur, ville, modifie_le, proprietaire:profils!comptes_proprietaire_id_fkey(prenom, nom, email)')
      .order('nom');
    if (r.error) { document.getElementById('liste').innerHTML = '<p class="status is-error">' + esc(C.errText(r.error)) + '</p>'; return; }
    comptes = r.data || [];
    afficher();
  }

  C.acces('comptes/index.html').then(function () {
    charger();
    document.getElementById('recherche').addEventListener('input', afficher);
    document.getElementById('filtre-statut').addEventListener('change', afficher);

    var f = document.getElementById('form-compte'), st = f.querySelector('.status');
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var d = new FormData(f), b = f.querySelector('[type=submit]');
      var ligne = { nom: (d.get('nom') || '').trim(), statut: d.get('statut') };
      ['secteur', 'ville', 'siren', 'site_web'].forEach(function (k) { var v = (d.get(k) || '').trim(); if (v) ligne[k] = v; });
      if (!ligne.nom) { C.setStatus(st, 'Le nom de la société est obligatoire.', 'error'); return; }
      if (ligne.siren && !/^[0-9]{9}$/.test(ligne.siren)) { C.setStatus(st, 'Le SIREN doit comporter 9 chiffres.', 'error'); return; }
      b.disabled = true; C.setStatus(st, 'Enregistrement…');
      var r = await db.from('comptes').insert(ligne);
      b.disabled = false;
      if (r.error) { C.setStatus(st, C.errText(r.error), 'error'); return; }
      f.reset(); C.setStatus(st, 'Compte ajouté.', 'ok');
      charger();
    });
  }).catch(function () { /* accès refusé ou non configuré : message déjà affiché */ });
})();

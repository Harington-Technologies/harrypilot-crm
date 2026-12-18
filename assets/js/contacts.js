// Contacts : liste paginée avec recherche (nom, société, fonction, e-mail), création et modification.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc, COM = window.COM;
  var $ = function (id) { return document.getElementById(id); };
  var PAR_PAGE = 50, page = 0, minuteur = null, lignes = [];

  async function charger() {
    var q = $('q').value.trim().replace(/[%,()]/g, ' '), st = $('f-statut').value;
    var req = db.from('contacts').select('*, compte:comptes(id, nom)', { count: 'exact' }).order('nom').range(page * PAR_PAGE, page * PAR_PAGE + PAR_PAGE - 1);
    if (st) req = req.eq('statut', st);
    if (q) {
      // Recherche sur le contact ou sur le nom de sa société
      var ids = await db.from('comptes').select('id').ilike('nom', '%' + q + '%').limit(200);
      var filtres = ['nom', 'prenom', 'fonction', 'email'].map(function (k) { return k + '.ilike.%' + q + '%'; });
      if (ids.data && ids.data.length) filtres.push('compte_id.in.(' + ids.data.map(function (x) { return x.id; }).join(',') + ')');
      req = req.or(filtres.join(','));
    }
    var r = await req;
    if (r.error) { $('liste').innerHTML = '<p class="status is-error">' + esc(C.errText(r.error)) + '</p>'; return; }
    lignes = r.data || [];
    var total = r.count || 0;
    $('total').textContent = '(' + C.n0(total) + ')';
    $('page-info').textContent = total ? (page * PAR_PAGE + 1) + '–' + (page * PAR_PAGE + lignes.length) + ' sur ' + C.n0(total) : '';
    $('prec').disabled = page === 0;
    $('suiv').disabled = (page + 1) * PAR_PAGE >= total;
    $('liste').innerHTML = lignes.length ? '<table><thead><tr><th>Contact</th><th class="texte">Société</th><th class="texte">Fonction</th><th class="texte">Coordonnées</th><th class="texte">Statut</th><th></th></tr></thead><tbody>' +
      lignes.map(function (c) {
        return '<tr><td class="texte"><strong>' + esc(C.nomComplet(c)) + '</strong></td><td class="texte">' +
          (c.compte ? '<a href="../comptes/fiche.html?id=' + c.compte.id + '">' + esc(c.compte.nom) + '</a>' : '—') + '</td><td class="texte">' +
          esc([c.fonction, c.service].filter(Boolean).join(' · ') || '—') + '</td><td class="texte small">' +
          (c.email ? '<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a><br>' : '') + esc([c.telephone, c.mobile].filter(Boolean).join(' · ')) +
          '</td><td class="texte">' + COM.badgeStatut(c.statut) + '</td><td><button class="bouton secondaire" type="button" data-contact="' + c.id + '">Modifier</button></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">Aucun contact.</p>';
  }

  C.acces('contacts/index.html').then(async function () {
    await C.listes();
    $('f-statut').innerHTML = C.options('statut_compte', null, 'Tous');
    charger();
    $('q').addEventListener('input', function () { clearTimeout(minuteur); minuteur = setTimeout(function () { page = 0; charger(); }, 300); });
    $('f-statut').addEventListener('change', function () { page = 0; charger(); });
    $('prec').addEventListener('click', function () { page--; charger(); });
    $('suiv').addEventListener('click', function () { page++; charger(); });
    $('nouveau').addEventListener('click', function () { COM.dialogueContact(null, null, function () { page = 0; charger(); }); });
    $('liste').addEventListener('click', function (e) {
      var b = e.target.closest('[data-contact]'); if (!b) return;
      var c = lignes.find(function (x) { return x.id === Number(b.dataset.contact); });
      COM.dialogueContact(c, c.compte, charger);
    });
  }).catch(function () { /* message déjà affiché */ });
})();

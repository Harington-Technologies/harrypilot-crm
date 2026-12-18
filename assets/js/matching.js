// Matching besoin → meilleurs profils (fonction « matcher »).
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc;
  var $ = function (id) { return document.getElementById(id); };
  var R = window.RenduMatching;

  async function historique() {
    var r = await db.from('matchings').select('id, besoin, analyse_besoin, le').order('le', { ascending: false }).limit(10);
    var l = r.data || [];
    $('historique').innerHTML = l.length ? l.map(function (m) {
      return '<div class="item"><a href="#" data-matching="' + m.id + '"><strong>' + esc((m.analyse_besoin && m.analyse_besoin.titre) || m.besoin.slice(0, 80)) + '</strong></a>' +
        '<span class="meta">' + new Date(m.le).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) + '</span></div>';
    }).join('') : '<p class="muted">Aucune recherche pour l\'instant.</p>';
  }

  C.acces('matching/index.html').then(async function () {
    await C.listes();
    historique();
    var f = $('form-besoin'), st = f.querySelector('.status');
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var besoin = f.elements.besoin.value.trim();
      if (besoin.length < 10) { C.setStatus(st, 'Décrivez le besoin.', 'error'); return; }
      var b = f.querySelector('[type=submit]'); b.disabled = true;
      $('analyse').innerHTML = ''; $('resultats').innerHTML = '';
      C.setStatus(st, "L'IA lit le besoin, cherche dans la base puis classe les profils… (20 à 40 secondes)");
      var debut = Date.now();
      var r = await db.functions.invoke('matcher', { body: {
        besoin: besoin, nombre: Number(f.elements.nombre.value),
        disponibilites: f.elements.dispo.value ? f.elements.dispo.value.split(',') : null } });
      b.disabled = false;
      if (r.error) {
        var msg = r.error.message;
        try { var corps = await r.error.context.json(); if (corps && corps.erreur) msg = corps.erreur; } catch (x) { /* illisible */ }
        C.setStatus(st, msg, 'error'); return;
      }
      var d = r.data;
      C.setStatus(st, d.resultats.length + ' profil' + (d.resultats.length > 1 ? 's' : '') + ' classé' + (d.resultats.length > 1 ? 's' : '') +
        ' parmi ' + d.examines + ' examinés, en ' + Math.round((Date.now() - debut) / 1000) + ' s.', 'ok');
      $('analyse').innerHTML = R.analyse(d.analyse, d.sens ? 'Recherche par le sens et par mots-clés.' : 'Recherche par mots-clés élargis (recherche par le sens indisponible).');
      $('resultats').innerHTML = R.resultats(d.resultats, d.conseil);
      historique();
    });
    $('historique').addEventListener('click', async function (e) {
      var a = e.target.closest('[data-matching]'); if (!a) return;
      e.preventDefault();
      var r = await db.from('matchings').select('*').eq('id', Number(a.dataset.matching)).single();
      if (!r.data) return;
      f.elements.besoin.value = r.data.besoin;
      $('analyse').innerHTML = R.analyse(r.data.analyse_besoin, 'Recherche du ' + new Date(r.data.le).toLocaleString('fr-FR') + ' (résultats de ce jour-là).');
      $('resultats').innerHTML = R.resultats((r.data.resultats || {}).resultats, (r.data.resultats || {}).conseil);
      window.scrollTo(0, 0);
    });
  }).catch(function () { /* message déjà affiché */ });
})();

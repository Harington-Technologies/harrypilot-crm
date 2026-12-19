// Consultants : indicateurs (en mission, intercontrat, fins de mission), liste filtrable.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc;
  var $ = function (id) { return document.getElementById(id); };
  var lignes = [], profils = {}, minuteur = null, filtreTuile = null;

  function normal(t) { return (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function joursAvant(d) { return d ? Math.ceil((new Date(d) - new Date(new Date().toDateString())) / 86400000) : null; }

  function badgeEtat(r) {
    var cls = { en_mission: 'etape-embauche', intercontrat: 'alerte', sortie: 'etape-refuse', conge: '', pipe_arrivee: '' }[r.etat] || '';
    return '<span class="badge ' + cls + '">' + esc(C.libelle('etat_ressource', r.etat)) + '</span>';
  }

  function tuiles() {
    var actifs = lignes.filter(function (r) { return r.etat !== 'sortie'; });
    var enMission = actifs.filter(function (r) { return r.etat === 'en_mission'; }).length;
    var inter = actifs.filter(function (r) { return r.etat === 'intercontrat'; });
    var fin30 = actifs.filter(function (r) { var j = joursAvant(r.mission_fin); return r.etat === 'en_mission' && j != null && j <= 30; }).length;
    var fin60 = actifs.filter(function (r) { var j = joursAvant(r.mission_fin); return r.etat === 'en_mission' && j != null && j <= 60; }).length;
    var arrivees = actifs.filter(function (r) { return r.etat === 'pipe_arrivee'; }).length;
    var t = [
      ['tous', 'Consultants actifs', actifs.length, ''],
      ['en_mission', 'En mission', enMission, actifs.length ? Math.round(enMission * 100 / actifs.length) + ' % d\'occupation' : ''],
      ['intercontrat', 'Intercontrat', inter.length, inter.length ? inter.reduce(function (s, r) { return s + (r.jours_intercontrat || 0); }, 0) + ' jours cumulés' : ''],
      ['fin30', 'Fin de mission < 30 j', fin30, 'à repositionner'],
      ['fin60', 'Fin de mission < 60 j', fin60, ''],
      ['pipe_arrivee', 'Arrivées prévues', arrivees, '']
    ];
    $('tuiles').innerHTML = t.map(function (x) {
      return '<button type="button" class="tuile' + (filtreTuile === x[0] ? ' active' : '') + (x[0] === 'intercontrat' && x[2] ? ' alerte' : '') + '" data-tuile="' + x[0] + '">' +
        '<span class="small muted">' + esc(x[1]) + '</span><strong>' + x[2] + '</strong><span class="small muted">' + esc(x[3]) + '</span></button>';
    }).join('');
  }

  function afficher() {
    var q = normal($('q').value.trim()), et = $('f-etat').value, ag = $('f-agence').value, ma = $('f-manager').value;
    var vus = lignes.filter(function (r) {
      var j = joursAvant(r.mission_fin);
      var okTuile = !filtreTuile || filtreTuile === 'tous' ? true
        : filtreTuile === 'fin30' ? r.etat === 'en_mission' && j != null && j <= 30
        : filtreTuile === 'fin60' ? r.etat === 'en_mission' && j != null && j <= 60
        : r.etat === filtreTuile;
      return okTuile && (!et || (et === 'actifs' ? r.etat !== 'sortie' : r.etat === et)) && (!ag || r.agence === ag) && (!ma || r.manager_id === ma) &&
        (!q || [r.prenom, r.nom, r.titre, (r.competences || []).join(' '), r.mission_client].some(function (v) { return normal(v).indexOf(q) >= 0; }));
    }).sort(function (a, b) {
      // Intercontrat d'abord, puis les fins de mission les plus proches
      var pa = a.etat === 'intercontrat' ? 0 : a.etat === 'en_mission' ? 1 : 2, pb = b.etat === 'intercontrat' ? 0 : b.etat === 'en_mission' ? 1 : 2;
      return pa - pb || String(a.mission_fin || '9999').localeCompare(String(b.mission_fin || '9999')) || String(a.nom).localeCompare(String(b.nom));
    });
    $('total').textContent = '(' + vus.length + ')';
    $('liste').innerHTML = vus.length ? '<table><thead><tr><th>Consultant</th><th class="texte">État</th><th class="texte">Mission en cours</th><th>Fin prévue</th>' +
      '<th>TJM</th><th class="texte">Agence</th><th class="texte">Manager</th></tr></thead><tbody>' +
      vus.map(function (r) {
        var j = joursAvant(r.mission_fin);
        var fin = r.etat === 'intercontrat' ? '<span class="alerte">depuis ' + (r.jours_intercontrat || 0) + ' j</span>'
          : r.mission_fin ? C.dateFr(r.mission_fin) + (j != null && j <= 60 ? ' <span class="badge ' + (j <= 30 ? 'alerte' : 'verdict-partiel') + '">' + (j < 0 ? 'dépassée' : j + ' j') + '</span>' : '') : '—';
        return '<tr class="lien" data-id="' + r.id + '"><td class="texte"><a href="fiche.html?id=' + r.id + '"><strong>' + esc(C.nomComplet(r)) + '</strong></a><br><span class="muted small">' +
          esc(r.titre || '') + '</span></td><td class="texte">' + badgeEtat(r) + '</td><td class="texte">' +
          (r.mission_titre ? esc(r.mission_titre) + (r.mission_client ? '<br><span class="muted small">' + esc(r.mission_client) + '</span>' : '') : '—') +
          '</td><td>' + fin + '</td><td>' + (r.mission_tjm ? C.n0(r.mission_tjm) + ' €' : '—') + '</td><td class="texte">' + esc(r.agence || '—') +
          '</td><td class="texte">' + esc(profils[r.manager_id] || '—') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">Aucun consultant.</p>';
  }

  C.acces('ressources/index.html').then(async function () {
    await C.listes();
    $('f-etat').innerHTML = '<option value="actifs">Actifs</option><option value="">Tous</option>' + C.options('etat_ressource');
    var p = await db.from('profils').select('id, prenom, nom, email').eq('actif', true);
    (p.data || []).forEach(function (x) { profils[x.id] = C.nomComplet(x); });
    $('f-manager').insertAdjacentHTML('beforeend', (p.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>'; }).join(''));
    var r = await db.from('ressources_vue').select('*').limit(5000);
    if (r.error) { $('liste').innerHTML = '<p class="status is-error">' + esc(C.errText(r.error)) + '</p>'; return; }
    lignes = r.data || [];
    var agences = Array.from(new Set(lignes.map(function (x) { return x.agence; }).filter(Boolean))).sort();
    $('f-agence').insertAdjacentHTML('beforeend', agences.map(function (a) { return '<option>' + esc(a) + '</option>'; }).join(''));
    tuiles(); afficher();
    $('q').addEventListener('input', function () { clearTimeout(minuteur); minuteur = setTimeout(afficher, 200); });
    ['f-etat', 'f-agence', 'f-manager'].forEach(function (k) { $(k).addEventListener('change', afficher); });
    $('tuiles').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tuile]'); if (!b) return;
      filtreTuile = filtreTuile === b.dataset.tuile ? null : b.dataset.tuile;
      tuiles(); afficher();
    });
    $('liste').addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-id]');
      if (tr && !e.target.closest('a')) location.href = 'fiche.html?id=' + tr.dataset.id;
    });
  }).catch(function () { /* message déjà affiché */ });
})();

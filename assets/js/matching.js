// Matching besoin → meilleurs profils (fonction « matcher »).
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc;
  var $ = function (id) { return document.getElementById(id); };
  var VERDICT = { excellent: 'Excellent', bon: 'Bon', partiel: 'Partiel', faible: 'Faible' };

  function puces(l, classe) {
    return (l || []).map(function (x) { return '<span class="puce' + (classe ? ' ' + classe : '') + '">' + esc(x) + '</span>'; }).join('');
  }

  function afficherAnalyse(a, meta) {
    if (!a) { $('analyse').innerHTML = ''; return; }
    var details = [a.lieu, a.teletravail, a.experience_min ? a.experience_min + ' ans min.' : null, a.demarrage, a.tjm_max ? 'TJM ≤ ' + a.tjm_max + ' €' : null,
      (a.langues || []).join(', ') || null, a.secteur].filter(Boolean);
    $('analyse').innerHTML = '<div class="carte"><h2>Besoin compris : ' + esc(a.titre) + '</h2>' +
      '<p class="slab" style="margin: 0">' + esc(a.synthese) + '</p>' +
      (details.length ? '<p class="muted small" style="margin: 0">' + esc(details.join(' · ')) + '</p>' : '') +
      '<div><strong class="small">Indispensable</strong><div class="puces">' + puces(a.competences_indispensables) + '</div></div>' +
      ((a.competences_souhaitees || []).length ? '<div><strong class="small">Souhaité</strong><div class="puces">' + puces(a.competences_souhaitees, 'rose') + '</div></div>' : '') +
      ((a.points_ambigus || []).length ? '<div class="bandeau"><strong>À préciser avec le client :</strong><ul style="margin: 6px 0 0">' +
        a.points_ambigus.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '') +
      (meta ? '<p class="muted small" style="margin: 0">' + esc(meta) + '</p>' : '') + '</div>';
  }

  function afficherResultats(res, conseil) {
    if (!res || !res.length) {
      $('resultats').innerHTML = '<div class="bandeau">' + esc(conseil || 'Aucun profil pertinent dans la base pour ce besoin.') + '</div>';
      return;
    }
    $('resultats').innerHTML = (conseil ? '<div class="bandeau">' + esc(conseil) + '</div>' : '') + res.map(function (r, i) {
      return '<div class="carte" style="gap: 10px">' +
        '<div class="ligne-actions" style="justify-content: space-between; align-items: flex-start">' +
          '<div><span class="muted small">#' + (i + 1) + '</span> <a href="../candidats/fiche.html?id=' + r.id + '"><strong style="font-size: 18px">' +
            esc([r.prenom, r.nom].filter(Boolean).join(' ')) + '</strong></a><br><span class="muted">' +
            esc([r.titre, r.ville, r.experience_annees != null ? r.experience_annees + ' ans d\'exp.' : null,
                 r.disponibilite ? C.libelle('disponibilite', r.disponibilite) : null].filter(Boolean).join(' · ')) + '</span></div>' +
          '<div style="text-align: right; min-width: 150px"><span class="badge verdict-' + esc(r.verdict) + '">' + esc(VERDICT[r.verdict] || r.verdict) + '</span>' +
            '<div style="font-size: 26px; font-weight: 600">' + r.score + '<span class="muted small">/100</span></div>' +
            '<div class="barre petite" style="margin-left: auto"><span style="width: ' + r.score + '%"></span></div></div>' +
        '</div>' +
        '<p class="slab" style="margin: 0">' + esc(r.phrase) + '</p>' +
        '<div class="colonnes" style="gap: 16px">' +
          '<div><strong class="small ok">Points forts</strong><ul style="margin: 4px 0 0; padding-left: 18px">' + (r.points_forts || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
          '<div><strong class="small alerte">Manques</strong><ul style="margin: 4px 0 0; padding-left: 18px">' + ((r.manques || []).length ? r.manques.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') : '<li>Aucun manque notable</li>') + '</ul></div>' +
        '</div>' +
        ((r.questions_entretien || []).length ? '<details><summary class="small">Questions à poser en entretien</summary><ul style="margin: 6px 0 0">' +
          r.questions_entretien.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></details>' : '') +
        '</div>';
    }).join('');
  }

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
      afficherAnalyse(d.analyse, d.sens ? 'Recherche par le sens et par mots-clés.' : 'Recherche par mots-clés élargis (recherche par le sens indisponible).');
      afficherResultats(d.resultats, d.conseil);
      historique();
    });
    $('historique').addEventListener('click', async function (e) {
      var a = e.target.closest('[data-matching]'); if (!a) return;
      e.preventDefault();
      var r = await db.from('matchings').select('*').eq('id', Number(a.dataset.matching)).single();
      if (!r.data) return;
      f.elements.besoin.value = r.data.besoin;
      afficherAnalyse(r.data.analyse_besoin, 'Recherche du ' + new Date(r.data.le).toLocaleString('fr-FR') + ' (résultats de ce jour-là).');
      afficherResultats((r.data.resultats || {}).resultats, (r.data.resultats || {}).conseil);
      window.scrollTo(0, 0);
    });
  }).catch(function () { /* message déjà affiché */ });
})();

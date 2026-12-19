// Rendu partagé des résultats du matching (page « Trouver un profil » et fiche besoin).
(function () {
  'use strict';
  var C = window.CRM, esc = C.esc;
  var racine = C.racine;
  var VERDICT = { excellent: 'Excellent', bon: 'Bon', partiel: 'Partiel', faible: 'Faible' };
  function puces(l, classe) {
    return (l || []).map(function (x) { return '<span class="puce' + (classe ? ' ' + classe : '') + '">' + esc(x) + '</span>'; }).join('');
  }

  function afficherAnalyse(a, meta) {
    if (!a) { return ''; return; }
    var details = [a.lieu, a.teletravail, a.experience_min ? a.experience_min + ' ans min.' : null, a.demarrage, a.tjm_max ? 'TJM ≤ ' + a.tjm_max + ' €' : null,
      (a.langues || []).join(', ') || null, a.secteur].filter(Boolean);
    return '<div class="carte"><h2>Besoin compris : ' + esc(a.titre) + '</h2>' +
      '<p class="slab" style="margin: 0">' + esc(a.synthese) + '</p>' +
      (details.length ? '<p class="muted small" style="margin: 0">' + esc(details.join(' · ')) + '</p>' : '') +
      '<div><strong class="small">Indispensable</strong><div class="puces">' + puces(a.competences_indispensables) + '</div></div>' +
      ((a.competences_souhaitees || []).length ? '<div><strong class="small">Souhaité</strong><div class="puces">' + puces(a.competences_souhaitees, 'rose') + '</div></div>' : '') +
      ((a.points_ambigus || []).length ? '<div class="bandeau"><strong>À préciser avec le client :</strong><ul style="margin: 6px 0 0">' +
        a.points_ambigus.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '') +
      (meta ? '<p class="muted small" style="margin: 0">' + esc(meta) + '</p>' : '') + '</div>';
  }

  // opts.positionnes : ids déjà positionnés sur le besoin ; si opts est fourni, un bouton « Positionner » s'affiche
  function afficherResultats(res, conseil, opts) {
    if (!res || !res.length) {
      return '<div class="bandeau">' + esc(conseil || 'Aucun profil pertinent dans la base pour ce besoin.') + '</div>';
    }
    return (conseil ? '<div class="bandeau">' + esc(conseil) + '</div>' : '') + res.map(function (r, i) {
      return '<div class="carte" style="gap: 10px">' +
        '<div class="ligne-actions" style="justify-content: space-between; align-items: flex-start">' +
          '<div><span class="muted small">#' + (i + 1) + '</span> <a href="../candidats/fiche.html?id=' + r.id + '"><strong style="font-size: 18px">' +
            esc([r.prenom, r.nom].filter(Boolean).join(' ')) + '</strong></a>' +
            (r.ressource ? ' <span class="badge ' + (r.ressource.etat === 'intercontrat' ? 'alerte' : 'etape-embauche') + '">Consultant Harington · ' +
              (r.ressource.etat === 'intercontrat' ? 'intercontrat' + (r.ressource.jours_intercontrat ? ' depuis ' + r.ressource.jours_intercontrat + ' j' : '')
               : r.ressource.etat === 'en_mission' ? 'libre le ' + C.dateFr(r.ressource.mission_fin) : 'arrivée prévue') + '</span>' : '') +
            '<br><span class="muted">' +
            esc([r.titre, r.ville, r.experience_annees != null ? r.experience_annees + ' ans d\'exp.' : null,
                 r.disponibilite ? C.libelle('disponibilite', r.disponibilite) : null].filter(Boolean).join(' · ')) + '</span></div>' +
          '<div style="text-align: right; min-width: 150px">' + (opts ? ((opts.positionnes || []).indexOf(r.id) >= 0
            ? '<span class="badge etape-embauche">Positionné</span> '
            : '<button class="bouton secondaire" type="button" data-positionner="' + r.id + '" data-rang="' + i + '">Positionner</button> ') : '') +
            '<span class="badge verdict-' + esc(r.verdict) + '">' + esc(VERDICT[r.verdict] || r.verdict) + '</span>' +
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


  window.RenduMatching = { analyse: afficherAnalyse, resultats: afficherResultats };
})();

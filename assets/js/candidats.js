// Liste des candidats : recherche (fonction rechercher_candidats), filtres, pagination, création.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc;
  var PAR_PAGE = 50, page = 0, minuteur = null, responsables = {};
  var $ = function (id) { return document.getElementById(id); };

  // Les filtres sont gardés dans l'adresse : on peut partager ou revenir sur une recherche.
  var params = new URLSearchParams(location.search);
  function versAdresse() {
    var p = new URLSearchParams();
    [['q', 'q'], ['f-vivier', 'vivier'], ['f-etape', 'etape'], ['f-dispo', 'dispo'], ['f-responsable', 'resp']].forEach(function (x) {
      if ($(x[0]).value) p.set(x[1], $(x[0]).value);
    });
    if ($('f-exclus').checked) p.set('exclus', '1');
    if (page) p.set('page', page + 1);
    history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : ''));
  }

  function badgeEtape(code) {
    return '<span class="badge etape-' + esc(code) + '">' + esc(C.libelle('etape_recrutement', code)) + '</span>';
  }

  async function charger() {
    versAdresse();
    var r = await db.rpc('rechercher_candidats', {
      q: $('q').value.trim() || null,
      p_vivier: $('f-vivier').value ? Number($('f-vivier').value) : null,
      p_etape: $('f-etape').value || null,
      p_disponibilite: $('f-dispo').value || null,
      p_responsable: $('f-responsable').value || null,
      p_inclure_exclus: $('f-exclus').checked,
      p_limite: PAR_PAGE,
      p_decalage: page * PAR_PAGE
    });
    if (r.error) { $('liste').innerHTML = '<p class="status is-error">' + esc(C.errText(r.error)) + '</p>'; return; }
    var lignes = r.data || [], total = lignes.length ? Number(lignes[0].total) : 0;
    $('total').textContent = '(' + C.n0(total) + ')';
    $('page-info').textContent = total ? (page * PAR_PAGE + 1) + '–' + (page * PAR_PAGE + lignes.length) + ' sur ' + C.n0(total) : '';
    $('prec').disabled = page === 0;
    $('suiv').disabled = (page + 1) * PAR_PAGE >= total;
    if (!lignes.length) {
      $('liste').innerHTML = '<p class="muted">Aucun candidat ne correspond.' +
        ($('q').value ? ' Essayez moins de mots ou un autre terme.' : '') + '</p>';
      return;
    }
    $('liste').innerHTML = '<table><thead><tr><th>Candidat</th><th class="texte">Compétences</th><th class="texte">Ville</th>' +
      '<th class="texte">Étape</th><th class="texte">Disponibilité</th><th class="texte">Chargé</th><th>Dernier contact</th></tr></thead><tbody>' +
      lignes.map(function (c) {
        var comp = (c.competences || []).slice(0, 5).map(function (x) { return '<span class="puce">' + esc(x) + '</span>'; }).join('');
        return '<tr class="lien" data-id="' + c.id + '"><td class="texte"><a href="fiche.html?id=' + c.id + '"><strong>' +
          esc([c.prenom, c.nom].filter(Boolean).join(' ')) + '</strong></a>' +
          (c.ne_plus_contacter ? ' <span class="badge alerte">Ne plus contacter</span>' : '') +
          '<br><span class="muted small">' + esc(c.titre || '') + (c.experience_annees != null ? ' · ' + c.experience_annees + ' an' + (c.experience_annees > 1 ? 's' : '') + ' d\'exp.' : '') +
          '</span></td><td class="texte"><div class="puces">' + comp + '</div></td><td class="texte">' + esc(c.ville || '—') +
          '</td><td class="texte">' + badgeEtape(c.etape) + '</td><td class="texte">' + esc(c.disponibilite ? C.libelle('disponibilite', c.disponibilite) : '—') +
          '</td><td class="texte">' + esc(responsables[c.responsable_id] || '—') + '</td><td>' + esc(C.delai(c.derniere_interaction_le)) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function relancer() { page = 0; charger(); }

  C.acces('candidats/index.html').then(async function (acc) {
    var L = await C.listes();
    $('f-etape').innerHTML = C.options('etape_recrutement', null, 'Toutes');
    $('f-dispo').innerHTML = C.options('disponibilite', null, 'Toutes');
    document.querySelector('#form-nouveau [name=source]').innerHTML = C.options('source', null, '—');

    var v = await db.from('viviers').select('id, nom').eq('archive', false).order('nom');
    $('f-vivier').insertAdjacentHTML('beforeend', (v.data || []).map(function (x) {
      return '<option value="' + x.id + '">' + esc(x.nom) + '</option>';
    }).join(''));
    var p = await db.from('profils').select('id, prenom, nom, email, role').in('role', ['recruteur', 'directeur', 'admin']).eq('actif', true);
    (p.data || []).forEach(function (x) { responsables[x.id] = C.nomComplet(x); });
    $('f-responsable').insertAdjacentHTML('beforeend', (p.data || []).map(function (x) {
      return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>';
    }).join(''));

    // Filtres repris de l'adresse
    $('q').value = params.get('q') || '';
    $('f-vivier').value = params.get('vivier') || '';
    $('f-etape').value = params.get('etape') || '';
    $('f-dispo').value = params.get('dispo') || '';
    $('f-responsable').value = params.get('resp') || '';
    $('f-exclus').checked = params.get('exclus') === '1';
    page = Math.max(0, (Number(params.get('page')) || 1) - 1);
    charger();

    $('q').addEventListener('input', function () { clearTimeout(minuteur); minuteur = setTimeout(relancer, 300); });
    ['f-vivier', 'f-etape', 'f-dispo', 'f-responsable', 'f-exclus'].forEach(function (id) { $(id).addEventListener('change', relancer); });
    $('prec').addEventListener('click', function () { page--; charger(); window.scrollTo(0, 0); });
    $('suiv').addEventListener('click', function () { page++; charger(); window.scrollTo(0, 0); });
    $('liste').addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-id]');
      if (tr && !e.target.closest('a')) location.href = 'fiche.html?id=' + tr.dataset.id;
    });

    // Création (recruteurs et managers)
    if (acc.profil.recruteur) {
      $('nouveau').classList.remove('cache');
      $('nouveau').addEventListener('click', function () { $('dlg-nouveau').showModal(); });
      $('annuler').addEventListener('click', function () { $('dlg-nouveau').close(); });
      var f = $('form-nouveau'), st = f.querySelector('.status');
      f.addEventListener('submit', async function (e) {
        e.preventDefault();
        var d = new FormData(f), nom = (d.get('nom') || '').trim();
        if (!nom) { C.setStatus(st, 'Le nom est obligatoire.', 'error'); return; }
        var email = (d.get('email') || '').trim().toLowerCase();
        // Doublon : même e-mail déjà en base
        if (email) {
          var dbl = await db.from('candidats').select('id, prenom, nom').contains('emails', [email]).limit(1);
          if (dbl.data && dbl.data.length) {
            C.setStatus(st, 'Cet e-mail existe déjà : ' + C.nomComplet(dbl.data[0]) + '. Ouverture de sa fiche…', 'error');
            setTimeout(function () { location.href = 'fiche.html?id=' + dbl.data[0].id; }, 1200);
            return;
          }
        }
        C.setStatus(st, 'Création…');
        var r = await db.from('candidats').insert({
          prenom: (d.get('prenom') || '').trim() || null, nom: nom, titre: (d.get('titre') || '').trim() || null,
          emails: email ? [email] : [], telephones: (d.get('telephone') || '').trim() ? [d.get('telephone').trim()] : [],
          ville: (d.get('ville') || '').trim() || null, source: d.get('source') || null,
          responsable_id: acc.profil.id, consentement_le: null
        }).select('id').single();
        if (r.error) { C.setStatus(st, C.errText(r.error), 'error'); return; }
        location.href = 'fiche.html?id=' + r.data.id;
      });
    }
  }).catch(function () { /* message déjà affiché */ });
})();

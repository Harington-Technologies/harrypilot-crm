// Pipeline de recrutement : une colonne par étape, glisser-déposer pour changer d'étape.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc;
  var $ = function (id) { return document.getElementById(id); };
  var etapes = [], peutModifier = false, minuteur = null;

  function carte(c) {
    return '<div class="fiche-mini"' + (peutModifier ? ' draggable="true"' : '') + ' data-id="' + c.id + '">' +
      '<a href="fiche.html?id=' + c.id + '"><strong>' + esc([c.prenom, c.nom].filter(Boolean).join(' ')) + '</strong></a>' +
      '<span class="muted">' + esc(c.titre || '') + '</span>' +
      '<span class="small muted">' + esc([c.ville, c.disponibilite ? C.libelle('disponibilite', c.disponibilite) : null].filter(Boolean).join(' · ')) + '</span></div>';
  }

  async function charger() {
    var filtres = {
      q: $('q').value.trim() || null,
      p_vivier: $('f-vivier').value ? Number($('f-vivier').value) : null,
      p_responsable: $('f-responsable').value || null,
      p_limite: 30
    };
    var res = await Promise.all(etapes.map(function (e) {
      return db.rpc('rechercher_candidats', Object.assign({ p_etape: e.code }, filtres));
    }));
    $('kanban').innerHTML = etapes.map(function (e, i) {
      var l = res[i].data || [], total = l.length ? Number(l[0].total) : 0;
      return '<section class="colonne" data-etape="' + esc(e.code) + '"><h3><span>' + esc(e.libelle) + '</span><span class="muted">' + C.n0(total) + '</span></h3>' +
        l.map(carte).join('') + (total > l.length ? '<a class="small" href="index.html?etape=' + esc(e.code) + '">Voir les ' + C.n0(total) + '</a>' : '') + '</section>';
    }).join('');
  }

  C.acces('candidats/pipeline.html').then(async function (acc) {
    peutModifier = acc.profil.recruteur;
    var L = await C.listes();
    etapes = L.etape_recrutement || [];
    var v = await db.from('viviers').select('id, nom').eq('archive', false).order('nom');
    $('f-vivier').insertAdjacentHTML('beforeend', (v.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(x.nom) + '</option>'; }).join(''));
    var p = await db.from('profils').select('id, prenom, nom, email').in('role', ['recruteur', 'directeur', 'admin']).eq('actif', true);
    $('f-responsable').insertAdjacentHTML('beforeend', (p.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>'; }).join(''));
    charger();

    $('q').addEventListener('input', function () { clearTimeout(minuteur); minuteur = setTimeout(charger, 300); });
    $('f-vivier').addEventListener('change', charger);
    $('f-responsable').addEventListener('change', charger);

    if (!peutModifier) return;
    var k = $('kanban'), deplace = null;
    k.addEventListener('dragstart', function (e) { deplace = e.target.closest('.fiche-mini'); e.dataTransfer.effectAllowed = 'move'; });
    k.addEventListener('dragover', function (e) {
      var col = e.target.closest('.colonne'); if (!col || !deplace) return;
      e.preventDefault();
      k.querySelectorAll('.survol').forEach(function (x) { x.classList.remove('survol'); });
      col.classList.add('survol');
    });
    k.addEventListener('dragleave', function (e) { var col = e.target.closest('.colonne'); if (col && !col.contains(e.relatedTarget)) col.classList.remove('survol'); });
    k.addEventListener('drop', async function (e) {
      var col = e.target.closest('.colonne'); if (!col || !deplace) return;
      e.preventDefault(); col.classList.remove('survol');
      if (deplace.parentElement === col) return;
      var nom = deplace.querySelector('strong').textContent, etape = col.dataset.etape;
      col.querySelector('h3').insertAdjacentElement('afterend', deplace);
      var r = await db.from('candidats').update({ etape: etape }).eq('id', Number(deplace.dataset.id));
      C.setStatus($('status'), r.error ? C.errText(r.error) : nom + ' → ' + C.libelle('etape_recrutement', etape) + '.', r.error ? 'error' : 'ok');
      deplace = null;
      charger();
    });
  }).catch(function () { /* message déjà affiché */ });
})();

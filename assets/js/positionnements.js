// Positionnements : vue d'ensemble (en cours par défaut), changement d'étape en ligne.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc;
  var $ = function (id) { return document.getElementById(id); };
  var EN_COURS = ['piste', 'cv_envoye', 'presente_client', 'entretien_client'];
  var lignes = [], profils = {}, minuteur = null;

  function normal(t) { return (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

  function afficher() {
    var q = normal($('q').value.trim()), et = $('f-etape').value, re = $('f-responsable').value;
    var vus = lignes.filter(function (p) {
      var b = p.besoin || {}, c = p.candidat || {};
      return (!et || (et === 'en_cours' ? EN_COURS.indexOf(p.etape) >= 0 : p.etape === et)) && (!re || p.responsable_id === re) &&
        (!q || [C.nomComplet(c), c.titre, b.titre, b.reference, b.compte && b.compte.nom].some(function (v) { return normal(v).indexOf(q) >= 0; }));
    });
    $('total').textContent = '(' + C.n0(vus.length) + ')';
    $('liste').innerHTML = vus.length ? '<table><thead><tr><th>Candidat</th><th class="texte">Besoin</th><th class="texte">Client</th><th class="texte">Étape</th>' +
      '<th class="texte">Suivi par</th><th>IA</th><th>Mis à jour</th></tr></thead><tbody>' +
      vus.map(function (p) {
        var b = p.besoin || {}, c = p.candidat || {};
        return '<tr data-pos="' + p.id + '"><td class="texte"><a href="../candidats/fiche.html?id=' + c.id + '"><strong>' + esc(C.nomComplet(c)) + '</strong></a><br><span class="muted small">' + esc(c.titre || '') + '</span></td>' +
          '<td class="texte"><a href="../besoins/fiche.html?id=' + b.id + '">' + esc(b.titre || '—') + '</a><br><span class="muted small">' + esc(b.reference || '') + '</span></td>' +
          '<td class="texte">' + esc((b.compte && b.compte.nom) || '—') + '</td>' +
          '<td class="texte"><select data-etape>' + C.options('etape_positionnement', p.etape) + '</select></td>' +
          '<td class="texte">' + esc(profils[p.responsable_id] || '—') + '</td><td>' + (p.score_ia == null ? '—' : p.score_ia) + '</td><td>' + esc(C.delai(p.modifie_le)) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">Aucun positionnement.</p>';
  }

  async function charger() {
    var r = await db.from('positionnements').select('id, etape, responsable_id, score_ia, modifie_le, candidat:candidats(id, prenom, nom, titre), besoin:opportunites(id, reference, titre, compte:comptes(nom))')
      .order('modifie_le', { ascending: false }).limit(5000);
    if (r.error) { $('liste').innerHTML = '<p class="status is-error">' + esc(C.errText(r.error)) + '</p>'; return; }
    lignes = r.data || [];
    afficher();
  }

  C.acces('positionnements/index.html').then(async function () {
    await C.listes();
    $('f-etape').innerHTML = '<option value="en_cours">En cours</option><option value="">Toutes</option>' + C.options('etape_positionnement');
    var p = await db.from('profils').select('id, prenom, nom, email').eq('actif', true);
    (p.data || []).forEach(function (x) { profils[x.id] = C.nomComplet(x); });
    $('f-responsable').insertAdjacentHTML('beforeend', (p.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>'; }).join(''));
    charger();
    $('q').addEventListener('input', function () { clearTimeout(minuteur); minuteur = setTimeout(afficher, 200); });
    $('f-etape').addEventListener('change', afficher);
    $('f-responsable').addEventListener('change', afficher);
    $('liste').addEventListener('change', async function (e) {
      if (!e.target.matches('[data-etape]')) return;
      var tr = e.target.closest('tr[data-pos]'), idPos = Number(tr.dataset.pos);
      var u = await db.from('positionnements').update({ etape: e.target.value }).eq('id', idPos);
      C.setStatus($('status'), u.error ? C.errText(u.error) : 'Étape mise à jour.', u.error ? 'error' : 'ok');
      var l = lignes.find(function (x) { return x.id === idPos; }); if (l && !u.error) { l.etape = e.target.value; l.modifie_le = new Date().toISOString(); }
    });
  }).catch(function () { /* message déjà affiché */ });
})();

// Fiche consultant : état, manager et RH (champs distincts), missions, emploi, coûts (managers), profil.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc, COM = window.COM;
  var $ = function (id) { return document.getElementById(id); };
  var id = Number(new URLSearchParams(location.search).get('id'));
  var res = null, missions = [], profils = {}, idCompte = null, missionEditee = null, manager = false;
  var EMPLOI = ['type', 'contrat', 'agence', 'email_pro', 'date_entree', 'date_sortie', 'motif_sortie', 'societe_portage', 'notes'];

  function joursAvant(d) { return d ? Math.ceil((new Date(d) - new Date(new Date().toDateString())) / 86400000) : null; }

  async function recharger() {
    var r = await db.from('ressources_vue').select('*').eq('id', id).maybeSingle();
    res = r.data;
    return res;
  }

  function entete() {
    document.title = C.nomComplet(res) + ' — CRM Harington';
    $('nom').textContent = C.nomComplet(res);
    $('sous-titre').textContent = [res.titre, C.libelle('type_ressource', res.type), res.agence, res.date_entree ? 'depuis le ' + C.dateFr(res.date_entree) : null].filter(Boolean).join(' · ');
    $('etat').value = res.etat; $('manager').value = res.manager_id || ''; $('rh').value = res.rh_id || '';
    var j = joursAvant(res.mission_fin), a = '';
    if (res.etat === 'intercontrat') a = '<div class="bandeau"><strong>Intercontrat depuis ' + (res.jours_intercontrat || 0) + ' jours.</strong> ' +
      'Le matching le propose en priorité sur les besoins ouverts. <a href="../matching/index.html">Chercher un besoin</a> · <a href="../besoins/index.html">Voir les besoins ouverts</a></div>';
    else if (res.etat === 'en_mission' && j != null && j <= 60) a = '<div class="bandeau"><strong>Fin de mission ' + (j < 0 ? 'dépassée' : 'dans ' + j + ' jours') +
      '</strong> (' + C.dateFr(res.mission_fin) + ', ' + esc(res.mission_client || '') + '). Pensez à prolonger la mission ou à le repositionner.</div>';
    $('alerte').innerHTML = a;
    $('profil').innerHTML = '<div class="puces">' + (res.competences || []).slice(0, 20).map(function (x) { return '<span class="puce">' + esc(x) + '</span>'; }).join('') + '</div>' +
      '<p class="small muted" style="margin: 8px 0 0">' + esc([(res.emails || [])[0], (res.telephones || [])[0], res.ville].filter(Boolean).join(' · ')) + '</p>';
    $('lien-profil').href = '../candidats/fiche.html?id=' + res.candidat_id;
  }

  async function chargerMissions() {
    var r = await db.from('missions').select('*, compte:comptes(id, nom)').eq('ressource_id', id).order('date_debut', { ascending: false });
    missions = r.data || [];
    $('liste-missions').innerHTML = missions.length ? '<table><thead><tr><th>Mission</th><th class="texte">Client</th><th>Début</th><th>Fin</th><th>TJM</th><th></th></tr></thead><tbody>' +
      missions.map(function (m) {
        var enCours = !m.date_fin_reelle && m.date_debut <= new Date().toISOString().slice(0, 10);
        var fin = m.date_fin_reelle ? C.dateFr(m.date_fin_reelle) + ' <span class="muted small">terminée</span>' : m.date_fin_prevue ? C.dateFr(m.date_fin_prevue) + ' <span class="muted small">prévue</span>' : '—';
        return '<tr><td class="texte"><strong>' + esc(m.titre) + '</strong>' + (enCours ? ' <span class="badge etape-embauche">en cours</span>' : '') + '</td><td class="texte">' +
          (m.compte ? '<a href="../comptes/fiche.html?id=' + m.compte.id + '">' + esc(m.compte.nom) + '</a>' : '—') + '</td><td>' + C.dateFr(m.date_debut) + '</td><td>' + fin +
          '</td><td>' + (m.tjm_vente ? C.n0(m.tjm_vente) + ' €' : '—') + '</td><td><div class="ligne-actions" style="justify-content: flex-end">' +
          (enCours ? '<button class="bouton secondaire" type="button" data-prolonger="' + m.id + '">Prolonger</button>' : '') +
          '<button class="bouton secondaire" type="button" data-mission="' + m.id + '">Modifier</button></div></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">Aucune mission.</p>';
  }

  function marge() {
    var f = $('form-couts'), cout = Number(f.elements.cout_journalier.value), tjm = Number(f.elements.tjm_cible.value) || Number(res.mission_tjm);
    $('marge').textContent = cout && tjm ? 'Marge journalière ' + (res.mission_tjm ? 'sur la mission en cours' : 'cible') + ' : ' + C.n0(tjm - cout) + ' € (' + Math.round((tjm - cout) * 100 / tjm) + ' %)' : '';
  }

  async function ouvrirMission(m) {
    missionEditee = m || null;
    var dlg = $('dlg-mission'), f = dlg.querySelector('form');
    f.reset(); C.setStatus(f.querySelector('.status'), '');
    dlg.querySelector('[data-titre]').textContent = m ? 'Modifier la mission' : 'Nouvelle mission';
    if (!idCompte) idCompte = await COM.champCompte(f.elements.compte, $('dl-comptes'));
    if (m) {
      ['titre', 'date_debut', 'date_fin_prevue', 'date_fin_reelle', 'tjm_vente', 'lieu'].forEach(function (k) { f.elements[k].value = m[k] == null ? '' : m[k]; });
      f.elements.compte.value = m.compte ? m.compte.nom : '';
    } else {
      f.elements.date_debut.value = new Date().toISOString().slice(0, 10);
    }
    dlg.showModal();
  }

  C.acces('ressources/fiche.html').then(async function (acc) {
    manager = acc.profil.manager;
    await C.listes();
    if (!id || !(await recharger())) { document.querySelector('main').innerHTML = '<div class="bandeau">Consultant introuvable.</div>'; return; }
    var p = await db.from('profils').select('id, prenom, nom, email').eq('actif', true);
    (p.data || []).forEach(function (x) { profils[x.id] = C.nomComplet(x); });
    var opts = (p.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>'; }).join('');
    $('etat').innerHTML = C.options('etat_ressource');
    $('manager').insertAdjacentHTML('beforeend', opts); $('rh').insertAdjacentHTML('beforeend', opts);
    var fe = $('form-emploi');
    fe.elements.type.innerHTML = C.options('type_ressource');
    fe.elements.contrat.innerHTML = C.options('contrat', null, '—');
    EMPLOI.forEach(function (k) { fe.elements[k].value = res[k] == null ? '' : res[k]; });
    entete(); chargerMissions();

    // Coûts : réservés aux managers (la base refuse de toute façon les autres)
    if (manager) {
      var fc = $('form-couts'); fc.classList.remove('cache');
      var c = await db.from('ressource_couts').select('*').eq('ressource_id', id).maybeSingle();
      if (c.data) ['cout_journalier', 'salaire_annuel', 'tjm_cible'].forEach(function (k) { fc.elements[k].value = c.data[k] == null ? '' : c.data[k]; });
      marge();
      fc.addEventListener('input', marge);
      fc.addEventListener('submit', async function (e) {
        e.preventDefault();
        var v = function (k) { return fc.elements[k].value === '' ? null : Number(fc.elements[k].value); };
        var u = await db.from('ressource_couts').upsert({ ressource_id: id, cout_journalier: v('cout_journalier'), salaire_annuel: v('salaire_annuel'), tjm_cible: v('tjm_cible') });
        C.setStatus(fc.querySelector('.status'), u.error ? C.errText(u.error) : 'Coûts enregistrés.', u.error ? 'error' : 'ok');
      });
    }

    var stE = $('status-entete');
    async function majEntete(champ, valeur, message) {
      var maj = {}; maj[champ] = valeur || null;
      if (champ === 'etat' && valeur === 'intercontrat') maj.intercontrat_depuis = new Date().toISOString().slice(0, 10);
      var u = await db.from('ressources').update(maj).eq('id', id);
      if (u.error) { C.setStatus(stE, C.errText(u.error), 'error'); await recharger(); entete(); return; }
      await recharger(); entete(); C.setStatus(stE, message, 'ok');
    }
    $('etat').addEventListener('change', function () { majEntete('etat', this.value, 'État : ' + C.libelle('etat_ressource', this.value) + '.'); });
    $('manager').addEventListener('change', function () { majEntete('manager_id', this.value, 'Manager mis à jour.'); });
    $('rh').addEventListener('change', function () { majEntete('rh_id', this.value, 'Référent RH mis à jour.'); });

    fe.addEventListener('submit', async function (e) {
      e.preventDefault();
      var maj = {}; EMPLOI.forEach(function (k) { maj[k] = fe.elements[k].value.trim() || null; });
      if (maj.date_sortie && res.etat !== 'sortie' && confirm('Une date de sortie est renseignée. Passer le consultant à l\'état « Sorti » ?')) maj.etat = 'sortie';
      var u = await db.from('ressources').update(maj).eq('id', id);
      C.setStatus(fe.querySelector('.status'), u.error ? C.errText(u.error) : 'Enregistré.', u.error ? 'error' : 'ok');
      if (!u.error) { await recharger(); entete(); }
    });

    // Missions
    $('nouvelle-mission').addEventListener('click', function () { ouvrirMission(null); });
    $('liste-missions').addEventListener('click', async function (e) {
      var b = e.target.closest('[data-mission]');
      if (b) return ouvrirMission(missions.find(function (m) { return m.id === Number(b.dataset.mission); }));
      var pr = e.target.closest('[data-prolonger]'); if (!pr) return;
      var m = missions.find(function (x) { return x.id === Number(pr.dataset.prolonger); });
      var nouvelle = prompt('Nouvelle date de fin prévue (AAAA-MM-JJ) :', m.date_fin_prevue || '');
      if (!nouvelle) return;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nouvelle)) { C.setStatus(stE, 'Date au format AAAA-MM-JJ.', 'error'); return; }
      var u = await db.from('missions').update({ date_fin_prevue: nouvelle }).eq('id', m.id);
      C.setStatus(stE, u.error ? C.errText(u.error) : 'Mission prolongée jusqu\'au ' + C.dateFr(nouvelle) + '.', u.error ? 'error' : 'ok');
      await chargerMissions(); await recharger(); entete();
    });
    var dlg = $('dlg-mission'), fm = dlg.querySelector('form');
    dlg.querySelector('[data-fermer]').addEventListener('click', function () { dlg.close(); });
    fm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var st = fm.querySelector('.status'), d = new FormData(fm);
      if (!(d.get('titre') || '').trim() || !d.get('date_debut')) { C.setStatus(st, 'Intitulé et date de début obligatoires.', 'error'); return; }
      try {
        var cid = idCompte();
        if (!cid && (d.get('compte') || '').trim()) {
          if (!confirm('Le client « ' + d.get('compte').trim() + ' » n\'existe pas. Le créer ?')) return;
          cid = (await COM.creerCompte(d.get('compte'))).id;
        }
        var ligne = { ressource_id: id, compte_id: cid, titre: d.get('titre').trim(), date_debut: d.get('date_debut'),
          date_fin_prevue: d.get('date_fin_prevue') || null, date_fin_reelle: d.get('date_fin_reelle') || null,
          tjm_vente: d.get('tjm_vente') === '' ? null : Number(d.get('tjm_vente')), lieu: (d.get('lieu') || '').trim() || null };
        var r = missionEditee ? await db.from('missions').update(ligne).eq('id', missionEditee.id) : await db.from('missions').insert(ligne);
        if (r.error) throw r.error;
        dlg.close();
        await chargerMissions(); await recharger(); entete();
        C.setStatus(stE, 'Mission enregistrée.', 'ok');
      } catch (err) { C.setStatus(st, C.errText(err), 'error'); }
    });
  }).catch(function () { /* message déjà affiché */ });
})();

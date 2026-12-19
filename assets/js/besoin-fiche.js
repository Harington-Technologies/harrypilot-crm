// Fiche besoin : état et commercial (deux champs distincts), détail, matching IA rattaché, suivi, historique.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc, COM = window.COM, R = window.RenduMatching;
  var $ = function (id) { return document.getElementById(id); };
  var id = Number(new URLSearchParams(location.search).get('id'));
  var besoin = null, profils = {}, idCompte = null, positions = [], derniersResultats = [], suggestions = {};
  var TEXTES = ['titre', 'type_affaire', 'origine', 'lieu', 'teletravail', 'date_debut', 'date_reponse', 'motif_perte', 'description'];
  var NOMBRES = ['nb_consultants', 'duree_mois', 'tjm_min', 'tjm', 'probabilite', 'marge_estimee'];
  var TYPES = ['rdv_suivi', 'appel', 'email', 'presentation_client', 'note', 'rappel', 'tache'];

  function entete() {
    document.title = besoin.titre + ' — CRM Harington';
    $('titre').textContent = besoin.titre;
    var c = besoin.compte, ct = besoin.contact;
    $('sous-titre').innerHTML = esc(besoin.reference || '') + ' · ' + (c ? '<a href="../comptes/fiche.html?id=' + c.id + '">' + esc(c.nom) + '</a>' : '—') +
      (ct ? ' · ' + esc(C.nomComplet(ct)) + (ct.email ? ' (<a href="mailto:' + esc(ct.email) + '">' + esc(ct.email) + '</a>)' : '') : '') +
      (besoin.demarrage_asap ? ' · démarrage ASAP' : besoin.date_debut ? ' · début ' + C.dateFr(besoin.date_debut) : '');
    $('etape').value = besoin.etape;
    $('proprietaire').value = besoin.proprietaire_id || '';
  }

  async function contacts(choisi) {
    var cid = idCompte();
    var r = cid ? await db.from('contacts').select('id, prenom, nom').eq('compte_id', cid).order('nom') : { data: [] };
    $('form-besoin').elements.contact_id.innerHTML = '<option value="">—</option>' + (r.data || []).map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === choisi ? ' selected' : '') + '>' + esc(C.nomComplet(c)) + '</option>';
    }).join('');
  }

  function remplir() {
    var f = $('form-besoin');
    TEXTES.forEach(function (k) { f.elements[k].value = besoin[k] == null ? '' : besoin[k]; });
    NOMBRES.forEach(function (k) { f.elements[k].value = besoin[k] == null ? '' : besoin[k]; });
    f.elements.competences.value = (besoin.competences || []).join(', ');
    f.elements.demarrage_asap.checked = !!besoin.demarrage_asap;
    f.elements.compte.value = besoin.compte ? besoin.compte.nom : '';
  }

  async function recharger() {
    var r = await db.from('opportunites').select('*, compte:comptes(id, nom), contact:contacts(id, prenom, nom, email)').eq('id', id).maybeSingle();
    besoin = r.data;
    return besoin;
  }

  // Texte envoyé au matching : la description si elle existe, sinon les champs structurés
  function texteBesoin() {
    var b = besoin;
    var morceaux = [b.titre, b.description,
      (b.competences || []).length ? 'Compétences : ' + b.competences.join(', ') : null,
      b.lieu ? 'Lieu : ' + b.lieu : null, b.teletravail ? 'Télétravail : ' + b.teletravail : null,
      b.demarrage_asap ? 'Démarrage ASAP' : b.date_debut ? 'Démarrage : ' + b.date_debut : null,
      b.duree_mois ? 'Durée : ' + b.duree_mois + ' mois' : null, b.tjm ? 'TJM max : ' + b.tjm + ' €' : null,
      b.compte ? 'Client : ' + b.compte.nom : null];
    return morceaux.filter(Boolean).join('\n');
  }

  async function lancerMatching() {
    var st = $('status-matching'), b = $('matcher');
    b.disabled = true; $('analyse').innerHTML = ''; $('resultats').innerHTML = '';
    C.setStatus(st, "L'IA cherche et classe les profils… (20 à 40 secondes)");
    var debut = Date.now();
    var r = await db.functions.invoke('matcher', { body: { besoin: texteBesoin(), opportunite_id: id, nombre: 10,
      disponibilites: $('dispo').value ? $('dispo').value.split(',') : null } });
    b.disabled = false;
    if (r.error) {
      var msg = r.error.message;
      try { var corps = await r.error.context.json(); if (corps && corps.erreur) msg = corps.erreur; } catch (x) { /* illisible */ }
      C.setStatus(st, msg, 'error'); return;
    }
    var d = r.data;
    C.setStatus(st, d.resultats.length + ' profil(s) classé(s) parmi ' + d.examines + ' examinés, en ' + Math.round((Date.now() - debut) / 1000) + ' s.', 'ok');
    $('analyse').innerHTML = R.analyse(d.analyse, d.sens ? 'Recherche par le sens et par mots-clés.' : 'Recherche par mots-clés élargis.');
    derniersResultats = d.resultats;
    $('resultats').innerHTML = R.resultats(d.resultats, d.conseil, { positionnes: idsPositionnes() });
    precedents();
  }

  // ---------- Positionnements ----------
  function idsPositionnes() { return positions.map(function (p) { return p.candidat_id; }); }

  async function chargerPositions() {
    var r = await db.from('positionnements').select('*, candidat:candidats(id, prenom, nom, titre, ville, disponibilite, tjm_souhaite_min, tjm_souhaite_max)')
      .eq('opportunite_id', id).order('cree_le');
    positions = r.data || [];
    $('nb-pos').textContent = positions.length ? '(' + positions.length + ')' : '';
    var resp = Object.keys(profils).map(function (k) { return [k, profils[k]]; });
    $('liste-pos').innerHTML = positions.length ? '<table><thead><tr><th>Candidat</th><th class="texte">Étape</th><th class="texte">Suivi par</th>' +
      '<th>TJM proposé</th><th>IA</th><th class="texte">Commentaire</th><th></th></tr></thead><tbody>' +
      positions.map(function (p) {
        var c = p.candidat || {}, tjmSouhaite = c.tjm_souhaite_min || c.tjm_souhaite_max ? 'souhaité ' + [c.tjm_souhaite_min, c.tjm_souhaite_max].filter(Boolean).join('–') + ' €' : '';
        return '<tr data-pos="' + p.id + '"><td class="texte"><a href="../candidats/fiche.html?id=' + c.id + '"><strong>' + esc(C.nomComplet(c)) + '</strong></a><br><span class="muted small">' +
          esc([c.titre, c.ville, c.disponibilite ? C.libelle('disponibilite', c.disponibilite) : null].filter(Boolean).join(' · ')) + '</span></td>' +
          '<td class="texte"><select data-champ="etape">' + C.options('etape_positionnement', p.etape) + '</select></td>' +
          '<td class="texte"><select data-champ="responsable_id"><option value="">—</option>' + resp.map(function (x) {
            return '<option value="' + x[0] + '"' + (x[0] === p.responsable_id ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select></td>' +
          '<td><input data-champ="tjm_propose" type="number" min="0" step="10" value="' + (p.tjm_propose == null ? '' : p.tjm_propose) + '" style="width: 100px"><br><span class="muted small">' + esc(tjmSouhaite) + '</span></td>' +
          '<td>' + (p.score_ia == null ? '—' : '<span title="' + esc((p.avis_ia && p.avis_ia.phrase) || '') + '">' + p.score_ia + '</span>') + '</td>' +
          '<td class="texte"><input data-champ="commentaire" value="' + esc(p.commentaire || '') + '" placeholder="Note…"></td>' +
          '<td><div class="ligne-actions" style="justify-content: flex-end; flex-wrap: nowrap">' +
          (p.etape === 'gagne' ? '<button class="bouton" type="button" data-mission-pos="' + p.id + '">Créer la mission</button>'
            : ['piste', 'cv_envoye', 'presente_client', 'entretien_client'].indexOf(p.etape) >= 0 ? '<button class="bouton secondaire" type="button" data-email-pos="' + p.id + '">Présenter</button>' : '') +
          '<button class="bouton secondaire" type="button" data-retirer-pos="' + p.id + '" aria-label="Retirer ce positionnement">×</button></div></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">Aucun candidat positionné. Lancez la recherche de profils ci-dessous ou ajoutez un candidat par son nom.</p>';
    if (derniersResultats.length) $('resultats').innerHTML = R.resultats(derniersResultats, null, { positionnes: idsPositionnes() });
  }

  // ---------- Présentation au client : e-mail rédigé par l'IA, envoyé par Outlook ----------
  var posEmail = null, moi = null;
  function texteVersHtml(t) {
    return t.split(/\n{2,}/).map(function (bloc) {
      var lignes = bloc.split('\n');
      if (lignes.every(function (l) { return /^\s*[-•]\s+/.test(l); })) return '<ul>' + lignes.map(function (l) { return '<li>' + esc(l.replace(/^\s*[-•]\s+/, '')) + '</li>'; }).join('') + '</ul>';
      return '<p>' + lignes.map(esc).join('<br>') + '</p>';
    }).join('');
  }
  function signature() {
    return '\n\n' + [moi ? C.nomComplet(moi) : '', 'Harington'].filter(Boolean).join('\n');
  }
  async function rediger() {
    var f = $('dlg-email').querySelector('form'), st = f.querySelector('.status');
    C.setStatus(st, "L'IA rédige l'e-mail… (5 à 15 secondes)");
    $('re-rediger').disabled = true;
    var r = await db.functions.invoke('rediger-email', { body: { positionnement_id: posEmail.id, anonyme: f.elements.anonyme.checked, consigne: f.elements.consigne.value.trim() || null } });
    $('re-rediger').disabled = false;
    if (r.error) {
      var msg = r.error.message;
      try { var corps = await r.error.context.json(); if (corps && corps.erreur) msg = corps.erreur; } catch (x) { /* illisible */ }
      C.setStatus(st, msg, 'error'); return;
    }
    f.elements.objet.value = r.data.objet;
    f.elements.corps.value = r.data.corps + signature();
    C.setStatus(st, 'Relisez et modifiez si besoin avant l\'envoi.', 'ok');
  }
  async function ouvrirEmail(p) {
    posEmail = p;
    var dlg = $('dlg-email'), f = dlg.querySelector('form');
    f.reset(); C.setStatus(f.querySelector('.status'), '');
    dlg.querySelector('[data-titre]').textContent = 'Présenter ' + C.nomComplet(p.candidat) + ' à ' + ((besoin.compte && besoin.compte.nom) || 'au client');
    f.elements.a.value = (besoin.contact && besoin.contact.email) || '';
    $('email-microsoft').classList.toggle('cache', !!(await C.jetonGraph()));
    var cv = await db.from('candidat_cv').select('id, chemin, nom_fichier, type_mime, principal').eq('candidat_id', p.candidat_id).order('principal', { ascending: false });
    f.elements.cv.innerHTML = '<option value="">Aucun</option>' + (cv.data || []).map(function (x, i) {
      return '<option value="' + esc(x.chemin) + '" data-nom="' + esc(x.nom_fichier || 'CV.pdf') + '" data-type="' + esc(x.type_mime || '') + '"' + (i === 0 ? ' selected' : '') + '>' + esc(x.nom_fichier || x.chemin) + '</option>';
    }).join('');
    dlg.showModal();
    rediger();
  }
  async function envoyerEmail(e) {
    e.preventDefault();
    var f = $('dlg-email').querySelector('form'), st = f.querySelector('.status'), b = f.querySelector('[type=submit]');
    var a = C.tableau(f.elements.a.value), cc = C.tableau(f.elements.cc.value);
    var ok = function (x) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x); };
    if (!a.length || !a.every(ok) || !cc.every(ok)) { C.setStatus(st, 'Vérifiez les adresses e-mail.', 'error'); return; }
    if (!f.elements.objet.value.trim() || !f.elements.corps.value.trim()) { C.setStatus(st, 'Objet et message obligatoires.', 'error'); return; }
    b.disabled = true;
    try {
      var pieces = [], opt = f.elements.cv.selectedOptions[0];
      if (f.elements.cv.value) {
        C.setStatus(st, 'Préparation du CV…');
        var dl = await db.storage.from('cv').download(f.elements.cv.value);
        if (dl.error) throw dl.error;
        if (dl.data.size > 3 * 1024 * 1024) throw new Error('CV trop lourd pour l\'envoi (3 Mo maximum).');
        pieces.push({ nom: opt.dataset.nom, type: opt.dataset.type || dl.data.type, contenu: await dl.data.arrayBuffer() });
      }
      C.setStatus(st, 'Envoi par Outlook…');
      var env = await C.envoyerOutlook({ a: a, cc: cc, objet: f.elements.objet.value.trim(), html: texteVersHtml(f.elements.corps.value.trim()), pieces: pieces });
      // Copie archivée dans le CRM + étape « CV envoyé »
      await db.from('emails_envoyes').insert({ positionnement_id: posEmail.id, opportunite_id: id, candidat_id: posEmail.candidat_id,
        contact_id: besoin.contact_id, compte_id: besoin.compte_id, expediteur: env.expediteur || (moi && moi.email) || '?',
        destinataires: a, copies: cc, objet: f.elements.objet.value.trim(), corps: f.elements.corps.value.trim(),
        pieces_jointes: pieces.map(function (p) { return p.nom; }) });
      if (posEmail.etape === 'piste') await db.from('positionnements').update({ etape: 'cv_envoye' }).eq('id', posEmail.id);
      $('dlg-email').close();
      C.setStatus($('status-pos'), 'E-mail envoyé depuis votre Outlook et archivé.', 'ok');
      await recharger(); entete(); chargerPositions(); chargerEmails(); actions(); historique();
    } catch (err) {
      if (err.code === 'microsoft') { $('email-microsoft').classList.remove('cache'); C.setStatus(st, 'Votre connexion Microsoft a expiré ou n\'est pas active : reconnectez-vous avec Microsoft, puis renvoyez.', 'error'); }
      else C.setStatus(st, C.errText(err), 'error');
    }
    b.disabled = false;
  }
  async function chargerEmails() {
    var r = await db.from('emails_envoyes').select('id, objet, corps, destinataires, pieces_jointes, envoye_le, expediteur, candidat:candidats(prenom, nom)').eq('opportunite_id', id).order('envoye_le', { ascending: false });
    var l = r.data || [];
    $('liste-emails').innerHTML = l.length ? l.map(function (m) {
      return '<details class="item"><summary><strong>' + esc(m.objet) + '</strong> <span class="meta">' + new Date(m.envoye_le).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) +
        ' · à ' + esc(m.destinataires.join(', ')) + '</span></summary><p class="small muted">De ' + esc(m.expediteur) + (m.pieces_jointes.length ? ' · pièce jointe : ' + esc(m.pieces_jointes.join(', ')) : '') + '</p><p>' + esc(m.corps) + '</p></details>';
    }).join('') : '<p class="muted">Aucun e-mail envoyé depuis le CRM.</p>';
  }

  // Positionnement gagné : le candidat devient consultant (si besoin) et la mission est créée
  async function creerMission(p) {
    var st = $('status-pos');
    var debut = prompt('Date de début de la mission (AAAA-MM-JJ) :', besoin.date_debut || new Date().toISOString().slice(0, 10));
    if (!debut) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(debut)) { C.setStatus(st, 'Date au format AAAA-MM-JJ.', 'error'); return; }
    var fin = null;
    if (besoin.duree_mois) { var d = new Date(debut); d.setMonth(d.getMonth() + besoin.duree_mois); d.setDate(d.getDate() - 1); fin = d.toISOString().slice(0, 10); }
    try {
      var r = await db.from('ressources').select('id').eq('candidat_id', p.candidat_id).maybeSingle();
      var rid = r.data && r.data.id;
      if (!rid) {
        var ins = await db.from('ressources').insert({ candidat_id: p.candidat_id, date_entree: debut, etat: 'pipe_arrivee', manager_id: besoin.proprietaire_id }).select('id').single();
        if (ins.error) throw ins.error;
        rid = ins.data.id;
      }
      var m = await db.from('missions').insert({ ressource_id: rid, compte_id: besoin.compte_id, opportunite_id: id, titre: besoin.titre,
        date_debut: debut, date_fin_prevue: fin, tjm_vente: p.tjm_propose || besoin.tjm, lieu: besoin.lieu });
      if (m.error) throw m.error;
      if (besoin.etape !== 'gagne') await db.from('opportunites').update({ etape: 'gagne' }).eq('id', id);
      location.href = '../ressources/fiche.html?id=' + rid;
    } catch (err) { C.setStatus(st, C.errText(err), 'error'); }
  }

  async function positionner(candidatId, infosIA) {
    var st = $('status-pos');
    var ligne = { opportunite_id: id, candidat_id: candidatId, origine: infosIA ? 'matching' : 'manuel' };
    if (infosIA) {
      ligne.score_ia = infosIA.score;
      ligne.avis_ia = { verdict: infosIA.verdict, phrase: infosIA.phrase, points_forts: infosIA.points_forts, manques: infosIA.manques, questions_entretien: infosIA.questions_entretien };
    }
    var r = await db.from('positionnements').insert(ligne);
    if (r.error) { C.setStatus(st, /duplicate/.test(r.error.message) ? 'Ce candidat est déjà positionné sur ce besoin.' : C.errText(r.error), 'error'); return; }
    C.setStatus(st, 'Candidat positionné.', 'ok');
    await chargerPositions();
  }

  async function suggerer() {
    var q = $('pos-recherche').value.trim();
    if (q.length < 2) return;
    var r = await db.rpc('rechercher_candidats', { q: q, p_limite: 15 });
    suggestions = {};
    $('dl-candidats').innerHTML = (r.data || []).map(function (c) {
      var lib = C.nomComplet(c) + (c.titre ? ' — ' + c.titre : '') + ' #' + c.id;
      suggestions[lib] = c.id;
      return '<option value="' + esc(lib) + '"></option>';
    }).join('');
  }

  async function precedents() {
    var r = await db.from('matchings').select('id, le, resultats').eq('opportunite_id', id).order('le', { ascending: false }).limit(10);
    var l = r.data || [];
    $('matchings-precedents').innerHTML = l.length ? 'Recherches précédentes : ' + l.map(function (m) {
      return '<a href="#" data-m="' + m.id + '">' + new Date(m.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) + '</a>';
    }).join(' · ') : '';
  }

  async function actions() {
    var r = await db.from('activites').select('id, type, sujet, compte_rendu, date_activite, auteur:profils!activites_auteur_id_fkey(prenom, nom, email)')
      .eq('opportunite_id', id).order('date_activite', { ascending: false });
    var l = r.data || [];
    $('liste-actions').innerHTML = l.length ? l.map(function (x) {
      return '<div class="item"><strong>' + esc(C.LIBELLES.activite[x.type] || x.type) + ' — ' + esc(x.sujet) + '</strong><span class="meta">' +
        new Date(x.date_activite).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) + ' · ' + esc(C.nomComplet(x.auteur)) + '</span>' +
        (x.compte_rendu ? '<p>' + esc(x.compte_rendu) + '</p>' : '') + '</div>';
    }).join('') : '<p class="muted">Aucune action.</p>';
  }

  async function historique() {
    var r = await db.from('besoin_etats').select('etape, le, par').eq('opportunite_id', id).order('le', { ascending: false });
    $('historique').innerHTML = (r.data || []).map(function (x) {
      return '<div class="item"><strong>' + esc(C.libelle('etat_besoin', x.etape)) + '</strong><span class="meta">' +
        new Date(x.le).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) + ' · ' + esc(profils[x.par] || '—') + '</span></div>';
    }).join('') || '<p class="muted">Aucun historique.</p>';
  }

  C.acces('besoins/fiche.html').then(async function () {
    if (!id || !(await C.listes()) || !(await recharger())) {
      document.querySelector('main').innerHTML = '<div class="bandeau">Besoin introuvable.</div>'; return;
    }
    var p = await db.from('profils').select('id, prenom, nom, email').eq('actif', true);
    (p.data || []).forEach(function (x) { profils[x.id] = C.nomComplet(x); });
    $('etape').innerHTML = C.options('etat_besoin');
    $('proprietaire').innerHTML = (p.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>'; }).join('');
    var f = $('form-besoin');
    f.elements.type_affaire.innerHTML = C.options('type_besoin', null, '—');
    f.elements.origine.innerHTML = C.options('origine_besoin', null, '—');
    idCompte = await COM.champCompte(f.elements.compte, $('dl-comptes'));
    entete(); remplir();
    await contacts(besoin.contact_id);
    precedents(); actions(); historique(); chargerEmails();
    await chargerPositions();
    var monId = (await db.auth.getUser()).data.user.id;
    moi = (await db.from('profils').select('prenom, nom, email').eq('id', monId).single()).data;
    var dlgE = $('dlg-email');
    dlgE.querySelector('[data-fermer]').addEventListener('click', function () { dlgE.close(); });
    dlgE.querySelector('form').addEventListener('submit', envoyerEmail);
    $('re-rediger').addEventListener('click', rediger);
    $('btn-microsoft').addEventListener('click', function () { C.connexionMicrosoft('besoins/fiche.html?id=' + id); });

    // Dernier matching déjà fait, s'il existe
    var dernier = await db.from('matchings').select('analyse_besoin, resultats, le').eq('opportunite_id', id).order('le', { ascending: false }).limit(1);
    if (dernier.data && dernier.data[0]) {
      var m = dernier.data[0];
      $('analyse').innerHTML = R.analyse(m.analyse_besoin, 'Dernière recherche : ' + new Date(m.le).toLocaleString('fr-FR') + '. Relancez pour tenir compte des nouveaux candidats.');
      derniersResultats = (m.resultats || {}).resultats || [];
      $('resultats').innerHTML = R.resultats(derniersResultats, (m.resultats || {}).conseil, { positionnes: idsPositionnes() });
    } else if (new URLSearchParams(location.search).get('matcher')) {
      history.replaceState(null, '', location.pathname + '?id=' + id);
      lancerMatching();
    }

    var stE = $('status-entete');
    $('etape').addEventListener('change', async function () {
      var u = await db.from('opportunites').update({ etape: this.value }).eq('id', id);
      if (u.error) { C.setStatus(stE, C.errText(u.error), 'error'); this.value = besoin.etape; return; }
      besoin.etape = this.value; C.setStatus(stE, 'État : ' + C.libelle('etat_besoin', this.value) + '.', 'ok'); historique();
    });
    $('proprietaire').addEventListener('change', async function () {
      var u = await db.from('opportunites').update({ proprietaire_id: this.value }).eq('id', id);
      if (u.error) { C.setStatus(stE, C.errText(u.error), 'error'); this.value = besoin.proprietaire_id; return; }
      besoin.proprietaire_id = this.value; C.setStatus(stE, 'Commercial mis à jour.', 'ok');
    });
    $('matcher').addEventListener('click', lancerMatching);
    $('resultats').addEventListener('click', function (e) {
      var b = e.target.closest('[data-positionner]'); if (!b) return;
      b.disabled = true;
      positionner(Number(b.dataset.positionner), derniersResultats[Number(b.dataset.rang)]);
    });
    var minuteurPos = null;
    $('pos-recherche').addEventListener('input', function () { clearTimeout(minuteurPos); minuteurPos = setTimeout(suggerer, 250); });
    $('form-pos').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = $('pos-recherche').value.trim(), cid = suggestions[v] || Number((v.match(/#(\d+)$/) || [])[1]);
      if (!cid) { C.setStatus($('status-pos'), 'Choisissez un candidat dans la liste proposée.', 'error'); return; }
      $('pos-recherche').value = '';
      positionner(cid, null);
    });
    // Modification en ligne : étape, suivi par, TJM, commentaire
    $('liste-pos').addEventListener('change', async function (e) {
      var champ = e.target.dataset.champ, tr = e.target.closest('tr[data-pos]'); if (!champ || !tr) return;
      var maj = {}, v = e.target.value;
      maj[champ] = champ === 'tjm_propose' ? (v === '' ? null : Number(v)) : (v || null);
      var u = await db.from('positionnements').update(maj).eq('id', Number(tr.dataset.pos));
      C.setStatus($('status-pos'), u.error ? C.errText(u.error) : 'Positionnement mis à jour.', u.error ? 'error' : 'ok');
      if (!u.error && champ === 'etape') { await recharger(); entete(); historique(); }
    });
    $('liste-pos').addEventListener('click', async function (e) {
      var be = e.target.closest('[data-email-pos]');
      if (be) return ouvrirEmail(positions.find(function (x) { return x.id === Number(be.dataset.emailPos); }));
      var bm = e.target.closest('[data-mission-pos]');
      if (bm) return creerMission(positions.find(function (x) { return x.id === Number(bm.dataset.missionPos); }));
      var b = e.target.closest('[data-retirer-pos]'); if (!b) return;
      if (!confirm('Retirer ce candidat du besoin ?')) return;
      var d = await db.from('positionnements').delete().eq('id', Number(b.dataset.retirerPos));
      if (d.error) { C.setStatus($('status-pos'), C.errText(d.error), 'error'); return; }
      chargerPositions();
    });
    $('matchings-precedents').addEventListener('click', async function (e) {
      var a = e.target.closest('[data-m]'); if (!a) return;
      e.preventDefault();
      var r = await db.from('matchings').select('analyse_besoin, resultats, le').eq('id', Number(a.dataset.m)).single();
      $('analyse').innerHTML = R.analyse(r.data.analyse_besoin, 'Recherche du ' + new Date(r.data.le).toLocaleString('fr-FR') + '.');
      derniersResultats = (r.data.resultats || {}).resultats || [];
      $('resultats').innerHTML = R.resultats(derniersResultats, (r.data.resultats || {}).conseil, { positionnes: idsPositionnes() });
    });

    f.elements.compte.addEventListener('change', function () { contacts(); });
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var st = f.querySelector('.status'), maj = {};
      TEXTES.forEach(function (k) { maj[k] = f.elements[k].value.trim() || null; });
      NOMBRES.forEach(function (k) { maj[k] = f.elements[k].value === '' ? null : Number(f.elements[k].value); });
      maj.competences = C.tableau(f.elements.competences.value);
      maj.demarrage_asap = f.elements.demarrage_asap.checked;
      maj.contact_id = f.elements.contact_id.value ? Number(f.elements.contact_id.value) : null;
      if (!maj.titre) { C.setStatus(st, "L'intitulé est obligatoire.", 'error'); return; }
      var cid = idCompte();
      try {
        if (!cid) {
          if (!confirm('La société « ' + f.elements.compte.value.trim() + ' » n\'existe pas. La créer ?')) return;
          cid = (await COM.creerCompte(f.elements.compte.value)).id;
        }
        maj.compte_id = cid;
        var u = await db.from('opportunites').update(maj).eq('id', id);
        if (u.error) throw u.error;
        await recharger(); entete();
        C.setStatus(st, 'Besoin enregistré.', 'ok');
      } catch (err) { C.setStatus(st, C.errText(err), 'error'); }
    });

    var fa = $('form-action');
    fa.elements.type.innerHTML = TYPES.map(function (k) { return '<option value="' + k + '">' + esc(C.LIBELLES.activite[k]) + '</option>'; }).join('');
    fa.elements.date_activite.value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    fa.addEventListener('submit', async function (e) {
      e.preventDefault();
      var d = new FormData(fa), st = fa.querySelector('.status');
      if (!(d.get('sujet') || '').trim()) { C.setStatus(st, 'Le sujet est obligatoire.', 'error'); return; }
      var ins = await db.from('activites').insert({ opportunite_id: id, compte_id: besoin.compte_id, contact_id: besoin.contact_id,
        type: d.get('type'), sujet: d.get('sujet').trim(), compte_rendu: (d.get('compte_rendu') || '').trim() || null, fait: true,
        date_activite: d.get('date_activite') ? new Date(d.get('date_activite')).toISOString() : new Date().toISOString() });
      if (ins.error) { C.setStatus(st, C.errText(ins.error), 'error'); return; }
      fa.elements.sujet.value = ''; fa.elements.compte_rendu.value = '';
      C.setStatus(st, 'Ajouté.', 'ok'); actions();
    });
  }).catch(function () { /* message déjà affiché */ });
})();

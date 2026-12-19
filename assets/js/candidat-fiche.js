// Fiche candidat : profil, étape et chargé (deux champs distincts), viviers, expériences, CV, actions, historique.
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc;
  var $ = function (id) { return document.getElementById(id); };
  var id = Number(new URLSearchParams(location.search).get('id'));
  var cand = null, peutModifier = false, profils = {};

  var TABLEAUX = ['competences', 'outils', 'domaines_activite', 'domaines_expertise', 'zones_mobilite'];
  var TEXTES = ['civilite', 'prenom', 'nom', 'linkedin', 'ville', 'code_postal', 'pays', 'titre', 'resume',
                'disponibilite', 'disponible_le', 'contrat_souhaite', 'source', 'source_detail', 'agence'];
  var NOMBRES = ['experience_annees', 'salaire_actuel', 'salaire_souhaite_min', 'salaire_souhaite_max', 'tjm_souhaite_min', 'tjm_souhaite_max'];

  function moisFr(d) {
    if (!d) return '';
    var x = new Date(d);
    return x.toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });
  }

  // ---------- En-tête ----------
  function entete() {
    var nom = [cand.prenom, cand.nom].filter(Boolean).join(' ');
    document.title = nom + ' — CRM Harington';
    $('nom').innerHTML = esc(nom) + (cand.ne_plus_contacter ? ' <span class="badge alerte">Ne plus contacter</span>' : '');
    $('sous-titre').textContent = [cand.titre, cand.ville, cand.experience_annees != null ? cand.experience_annees + ' ans d\'expérience' : null,
      'dernier contact ' + C.delai(cand.derniere_interaction_le)].filter(Boolean).join(' · ');
    $('etape').innerHTML = C.options('etape_recrutement', cand.etape);
    $('responsable').value = cand.responsable_id || '';
  }

  async function viviers() {
    var r = await db.from('candidat_viviers').select('vivier_id, viviers(nom)').eq('candidat_id', id);
    $('viviers').innerHTML = (r.data || []).length ? r.data.map(function (x) {
      return '<span class="puce rose">' + esc(x.viviers.nom) + (peutModifier ? ' <button type="button" data-retirer="' + x.vivier_id +
        '" aria-label="Retirer du vivier ' + esc(x.viviers.nom) + '">×</button>' : '') + '</span>';
    }).join('') : '<span class="muted small">Dans aucun vivier</span>';
  }

  // ---------- Profil ----------
  function remplirProfil() {
    var f = $('onglet-profil');
    TEXTES.forEach(function (k) { if (f.elements[k]) f.elements[k].value = cand[k] || ''; });
    NOMBRES.forEach(function (k) { f.elements[k].value = cand[k] == null ? '' : cand[k]; });
    TABLEAUX.forEach(function (k) { f.elements[k].value = (cand[k] || []).join(', '); });
    f.elements.emails.value = (cand.emails || []).join(', ');
    f.elements.telephones.value = (cand.telephones || []).join(', ');
    f.elements.diplomes.value = (cand.diplomes || []).join('\n');
    f.elements.consentement.checked = !!cand.consentement_le;
    f.elements.ne_plus_contacter.checked = !!cand.ne_plus_contacter;
  }

  async function langues() {
    var r = await db.from('candidat_langues').select('langue, niveau').eq('candidat_id', id);
    $('onglet-profil').elements.langues.value = (r.data || []).map(function (x) {
      return x.langue + (x.niveau ? ' : ' + C.libelle('niveau_langue', x.niveau) : '');
    }).join(', ');
  }

  function niveauDepuisTexte(t) {
    var s = (t || '').toLowerCase();
    var l = (C.listes && window.__listes && window.__listes.niveau_langue) || [];
    for (var i = 0; i < l.length; i++) if (s.indexOf(l[i].libelle.toLowerCase()) >= 0 || s.indexOf(l[i].code) >= 0) return l[i].code;
    return null;
  }

  async function enregistrerProfil(e) {
    e.preventDefault();
    var f = $('onglet-profil'), st = f.querySelector('.status');
    var maj = {};
    TEXTES.forEach(function (k) { if (f.elements[k]) maj[k] = f.elements[k].value.trim() || null; });
    NOMBRES.forEach(function (k) { var v = f.elements[k].value; maj[k] = v === '' ? null : Number(v); });
    TABLEAUX.forEach(function (k) { maj[k] = C.tableau(f.elements[k].value); });
    maj.emails = C.tableau(f.elements.emails.value).map(function (x) { return x.toLowerCase(); });
    maj.telephones = C.tableau(f.elements.telephones.value);
    maj.diplomes = f.elements.diplomes.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    maj.ne_plus_contacter = f.elements.ne_plus_contacter.checked;
    maj.consentement_le = f.elements.consentement.checked ? (cand.consentement_le || new Date().toISOString()) : null;
    if (!maj.nom) { C.setStatus(st, 'Le nom est obligatoire.', 'error'); return; }
    C.setStatus(st, 'Enregistrement…');
    var r = await db.from('candidats').update(maj).eq('id', id).select().single();
    if (r.error) { C.setStatus(st, C.errText(r.error), 'error'); return; }
    // Langues : « Anglais : courant, Arabe »
    var lg = C.tableau(f.elements.langues.value).map(function (x) {
      var p = x.split(':');
      return { candidat_id: id, langue: p[0].trim(), niveau: niveauDepuisTexte(p[1]) };
    }).filter(function (x) { return x.langue; });
    await db.from('candidat_langues').delete().eq('candidat_id', id);
    if (lg.length) await db.from('candidat_langues').insert(lg);
    cand = r.data; entete();
    C.setStatus(st, 'Fiche enregistrée.', 'ok');
  }

  // ---------- Expériences ----------
  async function experiences() {
    var r = await db.from('candidat_experiences').select('*').eq('candidat_id', id).order('debut', { ascending: false, nullsFirst: false });
    var l = r.data || [];
    $('liste-experiences').innerHTML = l.length ? l.map(function (x) {
      return '<div class="item"><strong>' + esc(x.poste || '—') + (x.societe ? ' · ' + esc(x.societe) : '') + '</strong>' +
        '<span class="meta">' + esc(moisFr(x.debut)) + (x.debut ? ' – ' + (x.fin ? esc(moisFr(x.fin)) : 'aujourd\'hui') : '') +
        (peutModifier ? ' · <a href="#" data-suppr-exp="' + x.id + '">Supprimer</a>' : '') + '</span>' +
        ((x.competences || []).length ? '<div class="puces">' + x.competences.map(function (c) { return '<span class="puce">' + esc(c) + '</span>'; }).join('') + '</div>' : '') +
        (x.description ? '<p>' + esc(x.description) + '</p>' : '') + '</div>';
    }).join('') : '<p class="muted">Aucune expérience saisie.</p>';
  }

  // ---------- CV ----------
  async function cvs() {
    var r = await db.from('candidat_cv').select('id, chemin, nom_fichier, taille, ajoute_le, principal').eq('candidat_id', id).order('ajoute_le', { ascending: false });
    var l = r.data || [];
    $('liste-cv').innerHTML = l.length ? '<table><thead><tr><th>Fichier</th><th>Taille</th><th>Déposé le</th><th></th></tr></thead><tbody>' +
      l.map(function (x) {
        return '<tr><td>' + esc(x.nom_fichier || x.chemin) + (x.principal ? ' <span class="badge">principal</span>' : '') + '</td><td>' +
          (x.taille ? Math.round(x.taille / 1024) + ' Ko' : '—') + '</td><td>' + C.dateFr(x.ajoute_le) +
          '</td><td><div class="ligne-actions" style="justify-content: flex-end"><button class="bouton secondaire" type="button" data-ouvrir="' + esc(x.chemin) + '">Ouvrir</button>' +
          (peutModifier ? '<button class="bouton secondaire" type="button" data-analyser="' + x.id + '" data-chemin="' + esc(x.chemin) + '">Analyser</button>' : '') + '</div></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">Aucun CV.</p>';
  }

  // ---------- Convertisseur de CV ----------
  var derniereAnalyse = null;
  async function lancerAnalyse(chemin, cvId) {
    var st = $('status-analyse');
    derniereAnalyse = null;
    $('apercu-analyse').innerHTML = '';
    $('completer').classList.add('cache'); $('remplacer').classList.add('cache');
    $('dlg-analyse').showModal();
    C.setStatus(st, "Lecture du CV par l'IA… (10 à 30 secondes)");
    try {
      var res = await window.CV_IA.analyser(chemin, cvId);
      derniereAnalyse = res.fiche;
      $('apercu-analyse').innerHTML = window.CV_IA.apercu(res.fiche);
      C.setStatus(st, 'Choisissez comment l\'appliquer à la fiche.', 'ok');
      $('completer').classList.remove('cache'); $('remplacer').classList.remove('cache');
    } catch (err) { C.setStatus(st, C.errText(err), 'error'); }
  }
  async function appliquerAnalyse(ecraser) {
    if (!derniereAnalyse) return;
    var st = $('status-analyse');
    if (ecraser && !confirm('Remplacer les informations de la fiche par celles du CV ?')) return;
    C.setStatus(st, 'Mise à jour de la fiche…');
    try {
      cand = await window.CV_IA.appliquer(cand, derniereAnalyse, ecraser);
      entete(); remplirProfil(); langues(); experiences();
      C.setStatus(st, 'Fiche mise à jour.', 'ok');
      setTimeout(function () { $('dlg-analyse').close(); }, 900);
    } catch (err) { C.setStatus(st, C.errText(err), 'error'); }
  }

  // ---------- Actions ----------
  async function actions() {
    var r = await db.from('activites').select('id, type, sujet, compte_rendu, date_activite, auteur:profils!activites_auteur_id_fkey(prenom, nom, email)')
      .eq('candidat_id', id).order('date_activite', { ascending: false });
    var l = r.data || [];
    $('liste-actions').innerHTML = l.length ? l.map(function (x) {
      return '<div class="item"><strong>' + esc(C.LIBELLES.activite[x.type] || x.type) + ' — ' + esc(x.sujet) + '</strong>' +
        '<span class="meta">' + new Date(x.date_activite).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) +
        ' · ' + esc(C.nomComplet(x.auteur)) + '</span>' + (x.compte_rendu ? '<p>' + esc(x.compte_rendu) + '</p>' : '') + '</div>';
    }).join('') : '<p class="muted">Aucune action.</p>';
  }

  // ---------- Lien avec le module Ressources ----------
  async function blocRessource() {
    var r = await db.from('ressources_vue').select('id, etat, mission_client, mission_fin, jours_intercontrat').eq('candidat_id', id).maybeSingle();
    if (r.data) {
      var x = r.data;
      $('bloc-ressource').innerHTML = '<div class="ligne-actions"><span class="badge etape-embauche">Consultant Harington</span> <span class="small">' +
        esc(C.libelle('etat_ressource', x.etat)) + (x.etat === 'en_mission' && x.mission_client ? ' chez ' + esc(x.mission_client) + (x.mission_fin ? ' jusqu\'au ' + C.dateFr(x.mission_fin) : '') : '') +
        (x.etat === 'intercontrat' ? ' depuis ' + (x.jours_intercontrat || 0) + ' jours' : '') + '</span> <a href="../ressources/fiche.html?id=' + x.id + '">Fiche consultant →</a></div>';
    } else if (peutModifier) {
      $('bloc-ressource').innerHTML = '<div class="ligne-actions"><button class="bouton secondaire" type="button" id="convertir">Embaucher : convertir en consultant</button>' +
        '<span class="muted small">Le profil, les CV et l\'historique sont conservés.</span></div>';
      $('convertir').addEventListener('click', async function () {
        var debut = prompt('Date d\'entrée (AAAA-MM-JJ) :', new Date().toISOString().slice(0, 10));
        if (!debut) return;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(debut)) { alert('Date au format AAAA-MM-JJ.'); return; }
        var ins = await db.from('ressources').insert({ candidat_id: id, date_entree: debut, contrat: cand.contrat_souhaite || 'cdi', agence: cand.agence,
          email_pro: null, etat: debut > new Date().toISOString().slice(0, 10) ? 'pipe_arrivee' : 'intercontrat',
          intercontrat_depuis: debut > new Date().toISOString().slice(0, 10) ? null : debut }).select('id').single();
        if (ins.error) { C.setStatus($('status-entete'), C.errText(ins.error), 'error'); return; }
        location.href = '../ressources/fiche.html?id=' + ins.data.id;
      });
    }
  }

  async function positionnements() {
    var r = await db.from('positionnements').select('id, etape, score_ia, cree_le, responsable_id, besoin:opportunites(id, reference, titre, etape, compte:comptes(nom))')
      .eq('candidat_id', id).order('cree_le', { ascending: false });
    var l = r.data || [];
    $('liste-positionnements').innerHTML = l.length ? '<table><thead><tr><th>Besoin</th><th class="texte">Client</th><th class="texte">Étape</th><th>IA</th><th class="texte">Suivi par</th><th>Le</th></tr></thead><tbody>' +
      l.map(function (p) {
        var b = p.besoin || {};
        return '<tr><td class="texte"><a href="../besoins/fiche.html?id=' + b.id + '"><strong>' + esc(b.titre || '—') + '</strong></a><br><span class="muted small">' + esc(b.reference || '') + '</span></td>' +
          '<td class="texte">' + esc((b.compte && b.compte.nom) || '—') + '</td><td class="texte"><span class="badge">' + esc(C.libelle('etape_positionnement', p.etape)) + '</span></td>' +
          '<td>' + (p.score_ia == null ? '—' : p.score_ia) + '</td><td class="texte">' + esc(profils[p.responsable_id] || '—') + '</td><td>' + C.dateFr(p.cree_le) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">Aucun positionnement.</p>';
  }

  async function historique() {
    var r = await db.from('candidat_etapes').select('etape, le, par').eq('candidat_id', id).order('le', { ascending: false });
    $('liste-historique').innerHTML = (r.data || []).map(function (x) {
      return '<div class="item"><strong>' + esc(C.libelle('etape_recrutement', x.etape)) + '</strong><span class="meta">' +
        new Date(x.le).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) + ' · ' + esc(profils[x.par] || '—') + '</span></div>';
    }).join('') || '<p class="muted">Aucun historique.</p>';
  }

  // ---------- Démarrage ----------
  C.acces('candidats/fiche.html').then(async function (acc) {
    if (!id) { document.querySelector('main').innerHTML = '<div class="bandeau">Candidat introuvable.</div>'; return; }
    peutModifier = acc.profil.recruteur;
    window.__listes = await C.listes();
    var r = await db.from('candidats').select('*').eq('id', id).maybeSingle();
    if (!r.data) { document.querySelector('main').innerHTML = '<div class="bandeau">Candidat introuvable ou non autorisé.</div>'; return; }
    cand = r.data;

    var p = await db.from('profils').select('id, prenom, nom, email, role').eq('actif', true);
    (p.data || []).forEach(function (x) { profils[x.id] = C.nomComplet(x); });
    $('responsable').insertAdjacentHTML('beforeend', (p.data || []).filter(function (x) { return x.role !== 'commercial'; }).map(function (x) {
      return '<option value="' + x.id + '">' + esc(C.nomComplet(x)) + '</option>';
    }).join(''));
    var f = $('onglet-profil');
    f.elements.disponibilite.innerHTML = C.options('disponibilite', null, '—');
    f.elements.contrat_souhaite.innerHTML = C.options('contrat', null, '—');
    f.elements.source.innerHTML = C.options('source', null, '—');
    $('form-action').elements.type.innerHTML = ['entretien_telephonique', 'entretien_visio', 'entretien_physique', 'appel', 'email',
      'linkedin', 'presentation_client', 'note', 'rappel'].map(function (k) { return '<option value="' + k + '">' + esc(C.LIBELLES.activite[k]) + '</option>'; }).join('');

    entete(); remplirProfil();
    viviers(); langues(); experiences(); cvs(); actions(); historique(); positionnements(); blocRessource();

    var tous = await db.from('viviers').select('id, nom').eq('archive', false).order('nom');
    $('ajout-vivier').insertAdjacentHTML('beforeend', (tous.data || []).map(function (x) { return '<option value="' + x.id + '">' + esc(x.nom) + '</option>'; }).join(''));

    // Onglets
    document.querySelectorAll('[data-onglet]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('[data-onglet]').forEach(function (x) {
          x.setAttribute('aria-selected', String(x === b));
          $('onglet-' + x.dataset.onglet).classList.toggle('cache', x !== b);
        });
      });
    });

    if (!peutModifier) {
      // Lecture seule pour les commerciaux
      document.querySelectorAll('main input, main select, main textarea, main button[type=submit]').forEach(function (x) { x.disabled = true; });
      $('ajout-vivier').classList.add('cache');
      document.querySelectorAll('#form-action input, #form-action select, #form-action textarea, #form-action button').forEach(function (x) { x.disabled = false; });
      return actionsEtCv(acc);
    }

    // Étape et chargé : enregistrés tout de suite, séparément
    var stE = $('status-entete');
    $('etape').addEventListener('change', async function () {
      var r = await db.from('candidats').update({ etape: this.value }).eq('id', id).select().single();
      if (r.error) { C.setStatus(stE, C.errText(r.error), 'error'); return; }
      cand = r.data; C.setStatus(stE, 'Étape : ' + C.libelle('etape_recrutement', cand.etape) + '.', 'ok'); historique();
    });
    $('responsable').addEventListener('change', async function () {
      var r = await db.from('candidats').update({ responsable_id: this.value || null }).eq('id', id);
      C.setStatus(stE, r.error ? C.errText(r.error) : 'Chargé de recrutement mis à jour.', r.error ? 'error' : 'ok');
    });
    $('ajout-vivier').addEventListener('change', async function () {
      if (!this.value) return;
      var r = await db.from('candidat_viviers').insert({ candidat_id: id, vivier_id: Number(this.value) });
      this.value = '';
      if (r.error && !/duplicate/.test(r.error.message)) C.setStatus(stE, C.errText(r.error), 'error');
      viviers();
    });
    $('viviers').addEventListener('click', async function (e) {
      var b = e.target.closest('[data-retirer]'); if (!b) return;
      await db.from('candidat_viviers').delete().eq('candidat_id', id).eq('vivier_id', Number(b.dataset.retirer));
      viviers();
    });

    f.addEventListener('submit', enregistrerProfil);

    var fe = $('form-experience');
    fe.addEventListener('submit', async function (e) {
      e.preventDefault();
      var d = new FormData(fe), st = fe.querySelector('.status');
      if (!(d.get('poste') || '').trim()) { C.setStatus(st, 'Le poste est obligatoire.', 'error'); return; }
      var r = await db.from('candidat_experiences').insert({
        candidat_id: id, poste: d.get('poste').trim(), societe: (d.get('societe') || '').trim() || null,
        debut: d.get('debut') ? d.get('debut') + '-01' : null, fin: d.get('fin') ? d.get('fin') + '-01' : null,
        competences: C.tableau(d.get('competences')), description: (d.get('description') || '').trim() || null
      });
      if (r.error) { C.setStatus(st, C.errText(r.error), 'error'); return; }
      fe.reset(); C.setStatus(st, 'Expérience ajoutée.', 'ok'); experiences();
    });
    $('liste-experiences').addEventListener('click', async function (e) {
      var a = e.target.closest('[data-suppr-exp]'); if (!a) return;
      e.preventDefault();
      if (!confirm('Supprimer cette expérience ?')) return;
      await db.from('candidat_experiences').delete().eq('id', Number(a.dataset.supprExp));
      experiences();
    });

    var fc = $('form-cv');
    fc.addEventListener('submit', async function (e) {
      e.preventDefault();
      var st = fc.querySelector('.status'), fichier = fc.elements.fichier.files[0];
      if (!fichier) { C.setStatus(st, 'Choisissez un fichier.', 'error'); return; }
      if (fichier.size > 10 * 1024 * 1024) { C.setStatus(st, 'Fichier trop lourd (10 Mo maximum).', 'error'); return; }
      C.setStatus(st, 'Envoi…');
      var propre = fichier.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_');
      var chemin = id + '/' + Date.now() + '-' + propre;
      var up = await db.storage.from('cv').upload(chemin, fichier, { contentType: fichier.type || undefined });
      if (up.error) { C.setStatus(st, C.errText(up.error), 'error'); return; }
      var dejaUn = await db.from('candidat_cv').select('id', { count: 'exact', head: true }).eq('candidat_id', id);
      var r = await db.from('candidat_cv').insert({ candidat_id: id, chemin: chemin, nom_fichier: fichier.name, type_mime: fichier.type,
        taille: fichier.size, principal: !dejaUn.count }).select('id').single();
      if (r.error) { C.setStatus(st, C.errText(r.error), 'error'); return; }
      fc.reset(); C.setStatus(st, 'CV déposé.', 'ok'); cvs();
      if (/\.(pdf|docx|txt)$/i.test(chemin)) lancerAnalyse(chemin, r.data.id);
    });

    $('completer').addEventListener('click', function () { appliquerAnalyse(false); });
    $('remplacer').addEventListener('click', function () { appliquerAnalyse(true); });
    $('fermer-analyse').addEventListener('click', function () { $('dlg-analyse').close(); });
    $('liste-cv').addEventListener('click', function (e) {
      var b = e.target.closest('[data-analyser]'); if (!b) return;
      lancerAnalyse(b.dataset.chemin, Number(b.dataset.analyser));
    });

    // CV venant de « Créer depuis un CV » (doublon détecté) : on le rattache à cette fiche
    var cvImporte = new URLSearchParams(location.search).get('cv');
    if (cvImporte) {
      history.replaceState(null, '', location.pathname + '?id=' + id);
      var deja = await db.from('candidat_cv').select('id').eq('chemin', cvImporte).maybeSingle();
      var cvId = deja.data && deja.data.id;
      if (!cvId) {
        var ins = await db.from('candidat_cv').insert({ candidat_id: id, chemin: cvImporte, nom_fichier: cvImporte.split('/').pop().replace(/^\d+-/, '') }).select('id').single();
        cvId = ins.data && ins.data.id;
      }
      cvs();
      if (cvId) lancerAnalyse(cvImporte, cvId);
    }

    actionsEtCv(acc);
  }).catch(function () { /* message déjà affiché */ });

  // Ouverture des CV et ajout d'actions : ouverts à tous les profils actifs
  function actionsEtCv(acc) {
    $('liste-cv').addEventListener('click', async function (e) {
      var b = e.target.closest('[data-ouvrir]'); if (!b) return;
      var s = await db.storage.from('cv').createSignedUrl(b.dataset.ouvrir, 300);
      if (s.data) window.open(s.data.signedUrl, '_blank', 'noopener');
    });
    var fa = $('form-action');
    fa.elements.date_activite.value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    fa.addEventListener('submit', async function (e) {
      e.preventDefault();
      var d = new FormData(fa), st = fa.querySelector('.status');
      if (!(d.get('sujet') || '').trim()) { C.setStatus(st, 'Le sujet est obligatoire.', 'error'); return; }
      var r = await db.from('activites').insert({
        candidat_id: id, type: d.get('type'), sujet: d.get('sujet').trim(), fait: true,
        compte_rendu: (d.get('compte_rendu') || '').trim() || null,
        date_activite: d.get('date_activite') ? new Date(d.get('date_activite')).toISOString() : new Date().toISOString()
      });
      if (r.error) { C.setStatus(st, C.errText(r.error), 'error'); return; }
      fa.elements.sujet.value = ''; fa.elements.compte_rendu.value = '';
      C.setStatus(st, 'Action ajoutée.', 'ok'); actions();
    });
  }
})();

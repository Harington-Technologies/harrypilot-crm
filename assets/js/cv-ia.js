// Convertisseur de CV : appel de la fonction « analyser-cv » et application du résultat à une fiche.
(function () {
  'use strict';
  var C = window.CRM, db = C.db;

  function nettoyerNom(n) {
    return n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_');
  }

  // Dépose un fichier dans le bucket « cv » et renvoie son chemin.
  async function deposer(fichier, dossier) {
    if (fichier.size > 10 * 1024 * 1024) throw new Error('Fichier trop lourd (10 Mo maximum).');
    if (!/\.(pdf|docx|txt)$/i.test(fichier.name)) throw new Error('Format accepté : PDF, Word .docx ou texte.');
    var chemin = dossier + '/' + Date.now() + '-' + nettoyerNom(fichier.name);
    var up = await db.storage.from('cv').upload(chemin, fichier, { contentType: fichier.type || undefined });
    if (up.error) throw up.error;
    return chemin;
  }

  // Analyse IA : { fiche, doublons, texte }
  async function analyser(chemin, cvId) {
    var r = await db.functions.invoke('analyser-cv', { body: { chemin: chemin, cv_id: cvId || null } });
    if (r.error) {
      var msg = r.error.message;
      try { var corps = await r.error.context.json(); if (corps && corps.erreur) msg = corps.erreur; } catch (e) { /* corps illisible */ }
      throw new Error(msg);
    }
    return r.data;
  }

  function mois(v) { return v && /^\d{4}-\d{2}$/.test(v) ? v + '-01' : null; }
  function union(a, b) {
    var vus = {}, res = [];
    (a || []).concat(b || []).forEach(function (x) { var k = String(x).toLowerCase(); if (x && !vus[k]) { vus[k] = 1; res.push(x); } });
    return res;
  }

  // Champs simples de la fiche IA → colonnes candidats
  var SIMPLES = ['civilite', 'prenom', 'nom', 'titre', 'resume', 'linkedin', 'ville', 'code_postal', 'pays', 'experience_annees', 'disponibilite'];
  var LISTES = ['emails', 'telephones', 'competences', 'outils', 'domaines_activite', 'domaines_expertise', 'diplomes', 'zones_mobilite'];

  function versCandidat(f) {
    var c = {};
    SIMPLES.forEach(function (k) { if (f[k] != null && f[k] !== '') c[k] = f[k]; });
    LISTES.forEach(function (k) { c[k] = f[k] || []; });
    c.emails = c.emails.map(function (e) { return e.toLowerCase(); });
    if (!c.nom) c.nom = 'À compléter';
    return c;
  }

  // Applique l'analyse à une fiche existante.
  // ecraser = false : on ne remplit que les champs vides et on ajoute aux listes.
  async function appliquer(candidat, f, ecraser) {
    var maj = {};
    SIMPLES.forEach(function (k) {
      if (f[k] == null || f[k] === '') return;
      if (ecraser || candidat[k] == null || candidat[k] === '') maj[k] = f[k];
    });
    LISTES.forEach(function (k) { maj[k] = ecraser ? (f[k] || []) : union(candidat[k], f[k]); });
    maj.emails = union([], maj.emails.map(function (e) { return e.toLowerCase(); }));
    var r = await db.from('candidats').update(maj).eq('id', candidat.id).select().single();
    if (r.error) throw r.error;
    await ajouterDetails(candidat.id, f, ecraser);
    return r.data;
  }

  // Expériences et langues
  async function ajouterDetails(id, f, ecraser) {
    var exp = (f.experiences || []).map(function (x, i) {
      return { candidat_id: id, poste: x.poste, societe: x.societe, lieu: x.lieu, debut: mois(x.debut), fin: mois(x.fin),
               competences: x.competences || [], description: x.description, ordre: i };
    });
    if (exp.length) {
      var existantes = await db.from('candidat_experiences').select('id', { count: 'exact', head: true }).eq('candidat_id', id);
      if (ecraser) await db.from('candidat_experiences').delete().eq('candidat_id', id);
      if (ecraser || !existantes.count) {
        var r = await db.from('candidat_experiences').insert(exp);
        if (r.error) throw r.error;
      }
    }
    var lg = (f.langues || []).filter(function (x) { return x.langue; })
      .map(function (x) { return { candidat_id: id, langue: x.langue, niveau: x.niveau || null }; });
    if (lg.length) {
      var r2 = await db.from('candidat_langues').upsert(lg, { onConflict: 'candidat_id,langue', ignoreDuplicates: !ecraser });
      if (r2.error) throw r2.error;
    }
  }

  // Résumé lisible de ce que l'IA a trouvé (aperçu avant validation)
  function apercu(f) {
    var esc = C.esc;
    var exp = (f.experiences || []).map(function (x) {
      return '<li><strong>' + esc(x.poste) + '</strong>' + (x.societe ? ' · ' + esc(x.societe) : '') +
        ' <span class="muted small">' + esc(x.debut || '?') + ' – ' + esc(x.fin || "aujourd'hui") + '</span></li>';
    }).join('');
    return '<div class="liste-items">' +
      '<div><strong style="font-size: 18px">' + esc([f.prenom, f.nom].filter(Boolean).join(' ') || '—') + '</strong><br>' +
      '<span class="muted">' + esc([f.titre, f.ville, f.pays, f.experience_annees ? f.experience_annees + ' ans d\'exp.' : null].filter(Boolean).join(' · ')) + '</span></div>' +
      (f.resume ? '<p class="slab" style="margin: 0">' + esc(f.resume) + '</p>' : '') +
      '<div class="puces">' + (f.competences || []).map(function (x) { return '<span class="puce">' + esc(x) + '</span>'; }).join('') + '</div>' +
      ((f.langues || []).length ? '<div class="small">Langues : ' + esc(f.langues.map(function (x) { return x.langue + (x.niveau ? ' (' + x.niveau + ')' : ''); }).join(', ')) + '</div>' : '') +
      (exp ? '<ul style="margin: 0; padding-left: 18px">' + exp + '</ul>' : '') +
      (f.qualite ? '<div class="bandeau">' + esc(f.qualite) + '</div>' : '') + '</div>';
  }

  window.CV_IA = { deposer: deposer, analyser: analyser, versCandidat: versCandidat, appliquer: appliquer, ajouterDetails: ajouterDetails, apercu: apercu };
})();

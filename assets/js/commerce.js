// Outils communs du module Commerce : choix d'un compte, fiche contact (création / modification).
(function () {
  'use strict';
  var C = window.CRM, db = C.db, esc = C.esc;

  // ---------- Comptes : liste pour les champs de saisie ----------
  var cacheComptes = null;
  async function comptes(forcer) {
    if (cacheComptes && !forcer) return cacheComptes;
    var r = await db.from('comptes').select('id, nom, ville').order('nom').limit(10000);
    cacheComptes = r.data || [];
    return cacheComptes;
  }
  // Remplit un <datalist> et renvoie une fonction qui traduit le texte saisi en id de compte (ou null)
  async function champCompte(input, datalist) {
    var l = await comptes();
    datalist.innerHTML = l.map(function (c) { return '<option value="' + esc(c.nom) + '">' + esc(c.ville || '') + '</option>'; }).join('');
    return function () {
      var v = input.value.trim().toLowerCase();
      for (var i = 0; i < l.length; i++) if (l[i].nom.toLowerCase() === v) return l[i].id;
      return null;
    };
  }
  async function creerCompte(nom) {
    var r = await db.from('comptes').insert({ nom: nom.trim(), statut: 'prospect' }).select('id, nom').single();
    if (r.error) throw r.error;
    cacheComptes = null;
    return r.data;
  }

  // ---------- Fiche contact (dialogue) ----------
  var dlg = null;
  function construire() {
    dlg = document.createElement('dialog');
    dlg.innerHTML = '<form class="carte" method="dialog" novalidate>' +
      '<h2 data-titre>Contact</h2>' +
      '<div class="champs" style="grid-template-columns: repeat(2, minmax(0, 1fr))">' +
      '<label style="grid-column: 1 / -1">Société<input name="compte" list="dl-comptes-contact" autocomplete="off" required><datalist id="dl-comptes-contact"></datalist></label>' +
      '<label>Prénom<input name="prenom"></label><label>Nom<input name="nom" required></label>' +
      '<label>Fonction<input name="fonction"></label><label>Service<input name="service"></label>' +
      '<label>E-mail<input name="email" type="email"></label><label>Téléphone<input name="telephone"></label>' +
      '<label>Mobile<input name="mobile"></label><label>LinkedIn<input name="linkedin" type="url" placeholder="https://"></label>' +
      '<label>Statut<select name="statut"></select></label>' +
      '<label style="grid-column: 1 / -1">Notes<textarea name="notes" rows="3"></textarea></label></div>' +
      '<div class="ligne-actions"><button class="bouton" type="submit">Enregistrer</button>' +
      '<button class="bouton secondaire" type="button" data-fermer>Annuler</button></div>' +
      '<p class="status" role="status"></p></form>';
    document.body.appendChild(dlg);
    dlg.querySelector('[data-fermer]').addEventListener('click', function () { dlg.close(); });
  }

  // contact : ligne existante ou null ; compte : { id, nom } facultatif ; apres(contact) appelé après enregistrement
  async function dialogueContact(contact, compte, apres) {
    if (!dlg) construire();
    var f = dlg.querySelector('form'), st = f.querySelector('.status');
    f.reset(); C.setStatus(st, '');
    f.elements.statut.innerHTML = C.options('statut_compte', (contact && contact.statut) || 'prospect');
    dlg.querySelector('[data-titre]').textContent = contact ? 'Modifier le contact' : 'Nouveau contact';
    var idCompte = await champCompte(f.elements.compte, dlg.querySelector('datalist'));
    if (compte) f.elements.compte.value = compte.nom;
    if (contact) ['prenom', 'nom', 'fonction', 'service', 'email', 'telephone', 'mobile', 'linkedin', 'notes'].forEach(function (k) {
      f.elements[k].value = contact[k] || '';
    });
    f.onsubmit = async function (e) {
      e.preventDefault();
      var d = new FormData(f);
      if (!(d.get('nom') || '').trim()) { C.setStatus(st, 'Le nom est obligatoire.', 'error'); return; }
      var cid = idCompte();
      try {
        if (!cid && (d.get('compte') || '').trim()) {
          if (!confirm('La société « ' + d.get('compte').trim() + ' » n\'existe pas. La créer ?')) return;
          cid = (await creerCompte(d.get('compte'))).id;
        }
        var ligne = { compte_id: cid, statut: d.get('statut') };
        ['prenom', 'nom', 'fonction', 'service', 'telephone', 'mobile', 'linkedin', 'notes'].forEach(function (k) { ligne[k] = (d.get(k) || '').trim() || null; });
        ligne.email = (d.get('email') || '').trim().toLowerCase() || null;
        if (!contact && ligne.email) {
          var dbl = await db.from('contacts').select('id, prenom, nom').eq('email', ligne.email).limit(1);
          if (dbl.data && dbl.data.length && !confirm('Un contact a déjà cet e-mail (' + C.nomComplet(dbl.data[0]) + '). Créer quand même ?')) return;
        }
        C.setStatus(st, 'Enregistrement…');
        var r = contact
          ? await db.from('contacts').update(ligne).eq('id', contact.id).select().single()
          : await db.from('contacts').insert(ligne).select().single();
        if (r.error) throw r.error;
        dlg.close();
        if (apres) apres(r.data);
      } catch (err) { C.setStatus(st, C.errText(err), 'error'); }
    };
    dlg.showModal();
  }

  function badgeStatut(code) {
    return '<span class="badge statut-' + esc(code) + '">' + esc(C.libelle('statut_compte', code)) + '</span>';
  }
  function badgeEtat(code) {
    var ouvert = ['besoin_identifie', 'en_cours', 'selectionne', 'qualifie', 'traite', 'positionne', 'soutenance', 'remplacement'].indexOf(code) >= 0;
    return '<span class="badge ' + (code === 'gagne' ? 'etape-embauche' : ouvert ? '' : 'etape-refuse') + '">' + esc(C.libelle('etat_besoin', code)) + '</span>';
  }

  window.COM = { comptes: comptes, champCompte: champCompte, creerCompte: creerCompte, dialogueContact: dialogueContact,
                 badgeStatut: badgeStatut, badgeEtat: badgeEtat,
                 ETATS_OUVERTS: ['besoin_identifie', 'en_cours', 'selectionne', 'qualifie', 'traite', 'positionne', 'soutenance', 'remplacement'] };
})();

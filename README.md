# crm.harrypilot.fr — CRM Harington

CRM interne des équipes commerciales Harington : comptes (clients et prospects), contacts, opportunités et activités (RDV, appels, notes).
Projet séparé du portail du siège ([my.harrypilot.fr](https://my.harrypilot.fr)), avec sa propre base Supabase.

## Règles

- **Aucun secret dans le code** : jamais de clé `sb_secret_…` / `service_role`, de jeton ou de mot de passe. Seule la clé *publishable* va dans `assets/js/config.js`.
- **Aucune donnée réelle dans le dépôt** (noms de clients, contacts, chiffres) : les données vivent uniquement dans Supabase.
- **Toute la sécurité est dans la base** (RLS). Une page ne doit jamais compter sur le JavaScript pour cacher une donnée.

## Stack

- HTML / CSS / JavaScript sans framework ni build, hébergé sur GitHub Pages (`CNAME` → `crm.harrypilot.fr`).
- [supabase-js v2](https://supabase.com/docs/reference/javascript) chargé depuis jsDelivr.
- Charte Harington : bleu `#354866`, rose `#C187A1`, Poppins + Roboto Slab (`assets/css/crm.css`).

## Arborescence

| Chemin | Rôle |
|---|---|
| `index.html`, `connexion.html`, `reset.html` | Accueil, connexion / création de compte (adresses Harington uniquement), nouveau mot de passe |
| `assets/js/config.js` | URL et clé publishable Supabase |
| `assets/js/crm.js` | Client Supabase, `CRM.acces()` (session + profil + menu), utilitaires (`esc`, `eur`, `dateFr`, libellés) |
| `candidats/index.html` + `candidats.js` | Recrutement : recherche (fonction SQL `rechercher_candidats`), filtres vivier / étape / disponibilité / chargé, création avec contrôle de doublon par e-mail |
| `candidats/fiche.html` + `candidat-fiche.js` | Fiche candidat : profil, étape et chargé de recrutement (deux champs distincts), viviers, expériences, CV (bucket privé `cv`), actions, historique des étapes |
| `candidats/pipeline.html` + `pipeline.js` | Pipeline par étape, glisser-déposer pour changer d'étape |
| `besoins/index.html` + `besoins.js` | Besoins : liste (ouverts par défaut), création avec pré-remplissage IA depuis l'e-mail du client (société et contact repérés, créés si absents) |
| `besoins/fiche.html` + `besoin-fiche.js` | Fiche besoin : état et commercial (champs distincts, état historisé), détail, matching IA rattaché au besoin, suivi |
| `positionnements/` + `positionnements.js` | Positionnements : vue d'ensemble (en cours par défaut), changement d'étape en ligne. Sur la fiche besoin : positionner depuis le matching (score et avis IA conservés) ou par nom ; étape et « suivi par » distincts, historisés ; le besoin passe à « positionné » dès qu'un CV part |
| `ressources/` + `ressources.js`, `ressource-fiche.js` | Consultants : tuiles (occupation, intercontrat, fins de mission < 30/60 j), liste ; fiche avec état / manager / RH distincts, missions (prolonger, terminer), coûts réservés aux managers (table `ressource_couts`), lien vers le profil. Chaque ressource s'appuie sur une fiche candidat (profil, CV, vecteur). Conversion candidat → consultant, création de mission depuis un positionnement gagné. États recalculés chaque nuit ; le matching place devant les consultants en intercontrat |
| `comptes/` + `comptes.js`, `compte-fiche.js` | Comptes : liste (contacts, besoins ouverts), fiche avec contacts, besoins et suivi commercial |
| `contacts/` + `contacts.js` | Contacts : recherche (nom, société, fonction, e-mail), création et modification (`commerce.js`) |
| `supabase/migrations/` | Schéma de la base, une migration par fichier (`AAAAMMJJHHMMSS_nom.sql`) |

Les trois modules retenus (Recrutement, Commerce, Ressources) sont en place. Reste : reprise Boond, CV au format Harington, envoi des e-mails de présentation. Elles sont déjà dans le menu (`CRM.MENU`, marquées `avenir`).
À venir côté IA : convertisseur de CV (Claude), recherche sémantique (colonne `candidats.embedding`, 1024 dimensions) et matching besoin → profils.

## Modèle de données

| Table | Contenu | Qui voit / modifie |
|---|---|---|
| `profils` | Un par utilisateur ; rôle `commercial`, `directeur` ou `admin` | Tous les profils actifs lisent ; l'admin modifie |
| `comptes` | Sociétés : statut (prospect, client…), secteur, SIREN, ville, propriétaire, ids HubSpot / Boond | Toute l'équipe lit ; propriétaire ou manager modifie |
| `contacts` | Personnes rattachées à un compte | Toute l'équipe lit ; propriétaire ou manager modifie |
| `opportunites` | Affaires : étape (qualification → gagnée/perdue), type, TJM, marge estimée, probabilité | Propriétaire ou manager |
| `activites` | RDV découverte / suivi, appels, e-mails, notes, tâches | Auteur ou manager |

« Manager » = rôle `directeur` ou `admin`.

## Démarrer (développeur)

1. Cloner le dépôt et servir le dossier en local : `python3 -m http.server 8000` puis ouvrir http://localhost:8000.
2. Créer son compte sur la page de connexion avec son adresse Harington et confirmer l'e-mail.
3. Pour qu'un lien de confirmation renvoie vers le local, `http://localhost:8000/**` doit figurer dans les redirections Supabase (voir plus bas).

## Façon de travailler

- On ne pousse **jamais directement sur `main`** : `main` = ce qui est en ligne.
- Une branche par sujet (`contacts`, `pipeline`, `fix-recherche-comptes`…), puis une **pull request** relue avant fusion.
- Changement de base = **nouveau fichier** dans `supabase/migrations/` (on ne modifie jamais une migration déjà appliquée), avec ses règles RLS. La migration est appliquée sur Supabase au moment de la fusion.
- Après une modification de CSS ou de JS, incrémenter le `?v=` dans les pages concernées (cache navigateur).

## Mise en service

1. Projet Supabase `harrypilot-crm` (région Paris) créé, migrations de `supabase/migrations/` appliquées.
2. Clé publishable renseignée dans `assets/js/config.js` (Supabase › Project Settings › API Keys).
3. Supabase › Authentication › URL Configuration : Site URL `https://crm.harrypilot.fr`, redirections `https://crm.harrypilot.fr/**` (et `http://localhost:8000/**` pour le développement).
4. Après la création du premier compte, le passer administrateur :
   `update profils set role = 'admin' where email = '…';`

## E-mails (Resend)

Les e-mails de connexion partent par Resend (SMTP personnalisé de Supabase, expéditeur `@harrypilot.fr`).
Modèles dans `supabase/templates/`, à coller dans Supabase › Authentication › Emails › Templates :

| Modèle Supabase | Fichier | Objet |
|---|---|---|
| Confirm signup | `confirmation.html` | Confirmez votre adresse — CRM Harington |
| Reset password | `reinitialisation.html` | Réinitialisez votre mot de passe — CRM Harington |

## IA (fonctions Supabase)

| Fonction | Rôle |
|---|---|
| `analyser-cv` | Lit un CV (PDF, PDF scanné, Word .docx, texte) déposé dans le bucket `cv`, l'envoie à Claude (`claude-sonnet-5-5`, sortie JSON imposée par schéma) et renvoie la fiche structurée + les doublons possibles (e-mail, téléphone, nom). Réservée aux recruteurs et managers. N'extrait jamais naissance, nationalité, situation familiale, n° de sécurité sociale. |
| `matcher` | Matching besoin → profils : Claude structure le besoin, la base combine recherche par le sens (vecteurs Mistral) et par mots-clés élargis (`candidats_proches`), puis Claude classe les ~30 meilleurs avec score, points forts, manques et questions d'entretien. Historique dans `matchings`. |
| `vectoriser` | Calcule les vecteurs `mistral-embed` des profils sans vecteur (nouveaux ou modifiés). Lancée toutes les 5 minutes par pg_cron. |
| `rediger-email` | Rédige l'e-mail de présentation d'un candidat au client (positionnement, besoin, profil, avis IA ; version anonymisée possible). L'envoi se fait ensuite depuis le navigateur par la boîte Outlook de l'utilisateur (Microsoft Graph, `Mail.Send`, connexion Microsoft via Supabase Auth « azure »), avec copie archivée dans `emails_envoyes`. |
| `verifier-cles` | Vérifie que `ANTHROPIC_API_KEY` et `MISTRAL_API_KEY` sont présentes et valides, sans les renvoyer. |

Secrets (Supabase › Edge Functions › Secrets) : `ANTHROPIC_API_KEY`, `MISTRAL_API_KEY`. Jamais dans le code.
Déploiement : `supabase functions deploy analyser-cv --project-ref flwqbvvzxddyqlnlrvsn`.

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
| `comptes/` + `assets/js/comptes.js` | Liste filtrable et création des comptes |
| `supabase/migrations/` | Schéma de la base, une migration par fichier (`AAAAMMJJHHMMSS_nom.sql`) |

Rubriques à construire : **Contacts**, **Besoins**, **Positionnements**, **Ressources**. Elles sont déjà dans le menu (`CRM.MENU`, marquées `avenir`).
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

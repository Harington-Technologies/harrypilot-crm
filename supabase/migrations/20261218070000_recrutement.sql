-- Module Recrutement — candidats, viviers, étapes, CV, recherche (plein texte + sémantique).
-- Principes : un candidat peut être dans plusieurs viviers ; l'étape de recrutement et la personne
-- responsable sont deux champs distincts ; pas de données administratives sensibles
-- (n° de sécurité sociale, situation familiale) côté candidat.

create extension if not exists unaccent with schema extensions;
create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Rôle recruteur
alter table public.profils drop constraint profils_role_check;
alter table public.profils add constraint profils_role_check
  check (role in ('commercial', 'recruteur', 'directeur', 'admin'));

create or replace function public.est_recruteur()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.mon_role() in ('recruteur', 'directeur', 'admin'), false)
$$;
revoke execute on function public.est_recruteur() from public, anon;

-- unaccent immuable (nécessaire pour une colonne de recherche générée)
create or replace function public.sans_accent(t text)
returns text language sql immutable parallel safe set search_path = public, extensions as $$
  select extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, ''))
$$;

-- array_to_string n'est pas immuable : enveloppe pour la colonne générée
create or replace function public.joindre(t text[])
returns text language sql immutable parallel safe as $$
  select coalesce(array_to_string(t, ' '), '')
$$;

-- ---------- Listes de valeurs (reprises de Boond, modifiables) ----------
-- liste : source, disponibilite, niveau_langue, outil, domaine_activite, domaine_expertise,
--         zone_mobilite, type_action, etape_recrutement, contrat, motif_refus…
create table public.listes (
  id bigint generated always as identity primary key,
  liste text not null,
  code text not null,
  libelle text not null,
  ordre int not null default 0,
  actif boolean not null default true,
  boond_id text,
  unique (liste, code)
);

insert into public.listes (liste, code, libelle, ordre) values
  ('etape_recrutement', 'a_qualifier', 'À qualifier', 10),
  ('etape_recrutement', 'qualifie', 'Qualifié', 20),
  ('etape_recrutement', 'entretien_rh', 'Entretien RH', 30),
  ('etape_recrutement', 'entretien_technique', 'Entretien technique', 40),
  ('etape_recrutement', 'presente_client', 'Présenté client', 50),
  ('etape_recrutement', 'proposition', 'Proposition', 60),
  ('etape_recrutement', 'embauche', 'Embauché', 70),
  ('etape_recrutement', 'refuse', 'Refusé', 80),
  ('etape_recrutement', 'desiste', 'Désisté', 90),
  ('disponibilite', 'immediate', 'Immédiate', 0),
  ('disponibilite', 'moins_1_mois', '< 1 mois', 1),
  ('disponibilite', '1_3_mois', 'De 1 à 3 mois', 2),
  ('disponibilite', '3_mois', '3 mois', 3),
  ('disponibilite', 'plus_3_mois', '> 3 mois', 4),
  ('source', 'jobboard', 'Jobboard', 0),
  ('source', 'cooptation_intervenant', 'Cooptation intervenant', 2),
  ('source', 'cooptation_client', 'Cooptation client', 3),
  ('source', 'reseau_social', 'Réseau social', 5),
  ('source', 'candidature_spontanee', 'Candidature spontanée', 6),
  ('source', 'partenaire', 'Partenaire / sous-traitant', 9),
  ('niveau_langue', 'scolaire', 'Scolaire', 1),
  ('niveau_langue', 'intermediaire', 'Intermédiaire', 2),
  ('niveau_langue', 'courant', 'Courant', 3),
  ('niveau_langue', 'maternel', 'Maternel', 4),
  ('contrat', 'cdi', 'CDI', 1),
  ('contrat', 'cdd', 'CDD', 2),
  ('contrat', 'freelance', 'Freelance', 3),
  ('contrat', 'portage', 'Portage', 4),
  ('contrat', 'stage', 'Stage / PFE', 5),
  ('contrat', 'alternance', 'Alternance', 6);

-- ---------- Viviers ----------
create table public.viviers (
  id bigint generated always as identity primary key,
  nom text not null unique check (char_length(nom) between 1 and 120),
  description text,
  archive boolean not null default false,
  boond_etat_id int unique,
  cree_le timestamptz not null default now()
);

-- ---------- Candidats ----------
create table public.candidats (
  id bigint generated always as identity primary key,
  boond_id text unique,
  civilite text check (civilite in ('M.', 'Mme')),
  prenom text,
  nom text not null,
  titre text,                                   -- intitulé du profil (ex. « Ingénieur QA automatisation »)
  resume text,                                  -- synthèse du profil
  emails text[] not null default '{}',
  telephones text[] not null default '{}',
  linkedin text,
  ville text,
  code_postal text,
  pays text,
  zones_mobilite text[] not null default '{}',
  disponibilite text,                           -- code de la liste « disponibilite »
  disponible_le date,
  experience_annees int check (experience_annees between 0 and 60),
  competences text[] not null default '{}',
  outils text[] not null default '{}',
  domaines_activite text[] not null default '{}',
  domaines_expertise text[] not null default '{}',
  diplomes text[] not null default '{}',
  source text,
  source_detail text,
  contrat_souhaite text,
  salaire_actuel numeric(10, 2),
  salaire_souhaite_min numeric(10, 2),
  salaire_souhaite_max numeric(10, 2),
  tjm_souhaite_min numeric(8, 2),
  tjm_souhaite_max numeric(8, 2),
  -- Étape et personne : deux notions séparées
  etape text not null default 'a_qualifier',
  responsable_id uuid references public.profils (id),   -- chargé de recrutement
  agence text,
  ne_plus_contacter boolean not null default false,
  consentement_le timestamptz,                  -- consentement RGPD au traitement
  derniere_interaction_le timestamptz not null default now(),
  ressource_boond_id text,                      -- converti en ressource (module Ressources à venir)
  note_globale numeric(3, 1) check (note_globale between 0 and 5),
  embedding extensions.vector(1024),            -- profil vectorisé pour la recherche sémantique
  embedding_le timestamptz,
  recherche tsvector generated always as (
    setweight(to_tsvector('french', public.sans_accent(coalesce(titre, ''))), 'A') ||
    setweight(to_tsvector('french', public.sans_accent(public.joindre(competences) || ' ' || public.joindre(outils))), 'A') ||
    setweight(to_tsvector('french', public.sans_accent(public.joindre(domaines_activite) || ' ' || public.joindre(domaines_expertise))), 'B') ||
    setweight(to_tsvector('french', public.sans_accent(coalesce(resume, '') || ' ' || public.joindre(diplomes))), 'C') ||
    setweight(to_tsvector('simple', public.sans_accent(coalesce(prenom, '') || ' ' || nom || ' ' || coalesce(ville, ''))), 'D')
  ) stored,
  cree_par uuid references public.profils (id) default auth.uid(),
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now()
);
create index candidats_recherche on public.candidats using gin (recherche);
create index candidats_competences on public.candidats using gin (competences);
create index candidats_nom_trgm on public.candidats using gin ((public.sans_accent(lower(coalesce(prenom, '') || ' ' || nom))) extensions.gin_trgm_ops);
create index candidats_emails on public.candidats using gin (emails);
create index candidats_etape on public.candidats (etape);
create index candidats_embedding on public.candidats using hnsw (embedding extensions.vector_cosine_ops);
create trigger candidats_modifie before update on public.candidats for each row execute function public.maj_modifie_le();

create table public.candidat_viviers (
  candidat_id bigint not null references public.candidats (id) on delete cascade,
  vivier_id bigint not null references public.viviers (id) on delete cascade,
  ajoute_le timestamptz not null default now(),
  primary key (candidat_id, vivier_id)
);
create index candidat_viviers_vivier on public.candidat_viviers (vivier_id);

-- Historique des étapes (qui a changé quoi, quand)
create table public.candidat_etapes (
  id bigint generated always as identity primary key,
  candidat_id bigint not null references public.candidats (id) on delete cascade,
  etape text not null,
  commentaire text,
  par uuid references public.profils (id) default auth.uid(),
  le timestamptz not null default now()
);
create index candidat_etapes_candidat on public.candidat_etapes (candidat_id, le desc);

create or replace function public.trace_etape()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.etape is distinct from old.etape then
    insert into public.candidat_etapes (candidat_id, etape, par) values (new.id, new.etape, auth.uid());
  end if;
  return new;
end $$;
revoke execute on function public.trace_etape() from public, anon, authenticated;
create trigger candidats_trace_etape after insert or update of etape on public.candidats
  for each row execute function public.trace_etape();

create table public.candidat_experiences (
  id bigint generated always as identity primary key,
  candidat_id bigint not null references public.candidats (id) on delete cascade,
  poste text,
  societe text,
  lieu text,
  debut date,
  fin date,                                     -- null = poste actuel
  competences text[] not null default '{}',
  description text,
  ordre int not null default 0
);
create index candidat_experiences_candidat on public.candidat_experiences (candidat_id);

create table public.candidat_langues (
  candidat_id bigint not null references public.candidats (id) on delete cascade,
  langue text not null,
  niveau text,
  primary key (candidat_id, langue)
);

create table public.candidat_cv (
  id bigint generated always as identity primary key,
  candidat_id bigint not null references public.candidats (id) on delete cascade,
  chemin text not null unique,                  -- chemin dans le bucket privé « cv »
  nom_fichier text,
  type_mime text,
  taille int,
  texte text,                                   -- texte extrait du CV
  principal boolean not null default false,
  analyse_ia jsonb,                             -- résultat brut de l'analyse IA
  analyse_ia_le timestamptz,
  boond_id text,
  ajoute_par uuid references public.profils (id) default auth.uid(),
  ajoute_le timestamptz not null default now()
);
create index candidat_cv_candidat on public.candidat_cv (candidat_id);

create table public.candidat_evaluations (
  id bigint generated always as identity primary key,
  candidat_id bigint not null references public.candidats (id) on delete cascade,
  critere text not null default 'global',       -- global, technique, communication, anglais…
  note numeric(3, 1) not null check (note between 0 and 5),
  commentaire text,
  auteur_id uuid references public.profils (id) default auth.uid(),
  le timestamptz not null default now()
);
create index candidat_evaluations_candidat on public.candidat_evaluations (candidat_id);

-- Les actions (entretiens, appels…) s'attachent aussi aux candidats
alter table public.activites add column candidat_id bigint references public.candidats (id) on delete cascade;
create index activites_candidat on public.activites (candidat_id);
alter table public.activites drop constraint activites_type_check;
alter table public.activites add constraint activites_type_check check (type in (
  'rdv_decouverte', 'rdv_suivi', 'rdv_autre', 'appel', 'email', 'note', 'tache', 'rappel',
  'entretien_telephonique', 'entretien_physique', 'entretien_visio', 'presentation_client', 'linkedin'));

-- Une action sur un candidat le « réveille » (sert à la durée de conservation RGPD)
create or replace function public.candidat_touche()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.candidat_id is not null then
    update public.candidats set derniere_interaction_le = greatest(derniere_interaction_le, new.date_activite)
    where id = new.candidat_id;
  end if;
  return new;
end $$;
revoke execute on function public.candidat_touche() from public, anon, authenticated;
create trigger activites_candidat_touche after insert on public.activites
  for each row execute function public.candidat_touche();

-- RGPD : candidats sans interaction depuis 2 ans (à purger ou à recontacter pour consentement)
create view public.candidats_a_purger with (security_invoker = true) as
  select id, prenom, nom, derniere_interaction_le from public.candidats
  where derniere_interaction_le < now() - interval '2 years';

-- ---------- RLS ----------
alter table public.listes enable row level security;
alter table public.viviers enable row level security;
alter table public.candidats enable row level security;
alter table public.candidat_viviers enable row level security;
alter table public.candidat_etapes enable row level security;
alter table public.candidat_experiences enable row level security;
alter table public.candidat_langues enable row level security;
alter table public.candidat_cv enable row level security;
alter table public.candidat_evaluations enable row level security;

-- Listes : lecture pour tous les comptes actifs, gestion par les admins
create policy listes_lecture on public.listes for select to authenticated using (public.est_actif());
create policy listes_admin on public.listes for all to authenticated
  using (public.mon_role() = 'admin') with check (public.mon_role() = 'admin');

-- Viviers : lecture pour tous, gestion par recruteurs et managers
create policy viviers_lecture on public.viviers for select to authenticated using (public.est_actif());
create policy viviers_gestion on public.viviers for all to authenticated
  using (public.est_recruteur()) with check (public.est_recruteur());

-- Candidats : toute l'équipe lit (les commerciaux proposent des profils),
-- recruteurs et managers créent et modifient, managers suppriment.
create policy candidats_lecture on public.candidats for select to authenticated using (public.est_actif());
create policy candidats_creation on public.candidats for insert to authenticated with check (public.est_recruteur());
create policy candidats_modif on public.candidats for update to authenticated
  using (public.est_recruteur()) with check (public.est_recruteur());
create policy candidats_suppr on public.candidats for delete to authenticated using (public.est_manager());

-- Tables filles : même logique que la fiche candidat
create policy cv_lecture on public.candidat_viviers for select to authenticated using (public.est_actif());
create policy cv_gestion on public.candidat_viviers for all to authenticated using (public.est_recruteur()) with check (public.est_recruteur());
create policy etapes_lecture on public.candidat_etapes for select to authenticated using (public.est_actif());
create policy exp_lecture on public.candidat_experiences for select to authenticated using (public.est_actif());
create policy exp_gestion on public.candidat_experiences for all to authenticated using (public.est_recruteur()) with check (public.est_recruteur());
create policy langues_lecture on public.candidat_langues for select to authenticated using (public.est_actif());
create policy langues_gestion on public.candidat_langues for all to authenticated using (public.est_recruteur()) with check (public.est_recruteur());
create policy fichiers_lecture on public.candidat_cv for select to authenticated using (public.est_actif());
create policy fichiers_gestion on public.candidat_cv for all to authenticated using (public.est_recruteur()) with check (public.est_recruteur());
create policy evals_lecture on public.candidat_evaluations for select to authenticated using (public.est_actif());
create policy evals_creation on public.candidat_evaluations for insert to authenticated
  with check (public.est_actif() and auteur_id = auth.uid());
create policy evals_modif on public.candidat_evaluations for update to authenticated
  using (auteur_id = auth.uid() or public.est_manager()) with check (auteur_id = auth.uid() or public.est_manager());
create policy evals_suppr on public.candidat_evaluations for delete to authenticated
  using (auteur_id = auth.uid() or public.est_manager());

-- Activités liées à un candidat : visibles par toute l'équipe recrutement
drop policy activites_lecture on public.activites;
create policy activites_lecture on public.activites for select to authenticated
  using (public.est_actif() and (auteur_id = auth.uid() or public.est_manager()
         or (candidat_id is not null and public.est_recruteur())));

-- ---------- Stockage des CV (bucket privé) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cv', 'cv', false, 10485760, array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text', 'text/plain'])
on conflict (id) do nothing;

create policy cv_fichiers_lecture on storage.objects for select to authenticated
  using (bucket_id = 'cv' and public.est_actif());
create policy cv_fichiers_depot on storage.objects for insert to authenticated
  with check (bucket_id = 'cv' and public.est_recruteur());
create policy cv_fichiers_modif on storage.objects for update to authenticated
  using (bucket_id = 'cv' and public.est_recruteur()) with check (bucket_id = 'cv' and public.est_recruteur());
create policy cv_fichiers_suppr on storage.objects for delete to authenticated
  using (bucket_id = 'cv' and public.est_manager());

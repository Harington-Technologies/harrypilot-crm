-- CRM Harington (crm.harrypilot.fr) — schéma initial
-- Profils, comptes (clients/prospects), contacts, opportunités, activités. RLS partout.

create table public.profils (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  prenom text,
  nom text,
  role text not null default 'commercial' check (role in ('commercial', 'directeur', 'admin')),
  agence text,
  actif boolean not null default true,
  cree_le timestamptz not null default now()
);

create or replace function public.creer_profil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(new.email) !~ '@(harington\.fr|harington\.eu|harington-it\.fr)$' then
    raise exception 'Adresse non autorisée : utilisez votre adresse Harington.';
  end if;
  insert into public.profils (id, email, prenom, nom)
  values (new.id, lower(new.email),
          nullif(new.raw_user_meta_data ->> 'prenom', ''),
          nullif(new.raw_user_meta_data ->> 'nom', ''))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.creer_profil();

create or replace function public.mon_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profils where id = auth.uid() and actif
$$;

create or replace function public.est_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.mon_role() in ('directeur', 'admin'), false)
$$;

create or replace function public.est_actif()
returns boolean language sql stable security definer set search_path = public as $$
  select public.mon_role() is not null
$$;

create or replace function public.maj_modifie_le()
returns trigger language plpgsql as $$
begin new.modifie_le := now(); return new; end $$;

-- ---------- Comptes (sociétés clientes et prospects) ----------
create table public.comptes (
  id bigint generated always as identity primary key,
  nom text not null check (char_length(nom) between 1 and 200),
  statut text not null default 'prospect' check (statut in ('prospect', 'client', 'ancien_client', 'partenaire')),
  secteur text,
  siren text check (siren is null or siren ~ '^[0-9]{9}$'),
  site_web text,
  ville text,
  agence text,
  proprietaire_id uuid references public.profils (id) default auth.uid(),
  hubspot_id text unique,
  boond_id text unique,
  notes text check (char_length(notes) <= 8000),
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now()
);
create unique index comptes_nom_unique on public.comptes (lower(nom));

-- ---------- Contacts ----------
create table public.contacts (
  id bigint generated always as identity primary key,
  compte_id bigint references public.comptes (id) on delete set null,
  prenom text,
  nom text not null,
  fonction text,
  email text,
  telephone text,
  linkedin text,
  proprietaire_id uuid references public.profils (id) default auth.uid(),
  hubspot_id text unique,
  notes text check (char_length(notes) <= 8000),
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now()
);
create index contacts_compte on public.contacts (compte_id);

-- ---------- Opportunités ----------
create table public.opportunites (
  id bigint generated always as identity primary key,
  compte_id bigint not null references public.comptes (id) on delete restrict,
  contact_id bigint references public.contacts (id) on delete set null,
  titre text not null check (char_length(titre) between 1 and 300),
  etape text not null default 'qualification'
    check (etape in ('qualification', 'besoin', 'positionnement', 'proposition', 'negociation', 'gagnee', 'perdue')),
  type_affaire text check (type_affaire in ('regie', 'forfait', 'centre_services', 'autre')),
  nb_consultants int check (nb_consultants >= 0),
  tjm numeric(10, 2) check (tjm >= 0),
  marge_estimee numeric(12, 2) check (marge_estimee >= 0),
  probabilite int check (probabilite between 0 and 100),
  date_cloture_prevue date,
  motif_perte text,
  proprietaire_id uuid not null references public.profils (id) default auth.uid(),
  boond_opportunite_id text,
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now()
);
create index opportunites_compte on public.opportunites (compte_id);
create index opportunites_proprietaire on public.opportunites (proprietaire_id);

-- ---------- Activités (RDV, appels, e-mails, notes) ----------
create table public.activites (
  id bigint generated always as identity primary key,
  type text not null check (type in ('rdv_decouverte', 'rdv_suivi', 'rdv_autre', 'appel', 'email', 'note', 'tache')),
  compte_id bigint references public.comptes (id) on delete cascade,
  contact_id bigint references public.contacts (id) on delete set null,
  opportunite_id bigint references public.opportunites (id) on delete cascade,
  date_activite timestamptz not null default now(),
  sujet text not null check (char_length(sujet) between 1 and 300),
  compte_rendu text check (char_length(compte_rendu) <= 8000),
  fait boolean not null default false,
  auteur_id uuid not null references public.profils (id) default auth.uid(),
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now()
);
create index activites_compte on public.activites (compte_id);
create index activites_opportunite on public.activites (opportunite_id);
create index activites_auteur_date on public.activites (auteur_id, date_activite desc);

create trigger comptes_modifie before update on public.comptes for each row execute function public.maj_modifie_le();
create trigger contacts_modifie before update on public.contacts for each row execute function public.maj_modifie_le();
create trigger opportunites_modifie before update on public.opportunites for each row execute function public.maj_modifie_le();
create trigger activites_modifie before update on public.activites for each row execute function public.maj_modifie_le();

-- ---------- RLS ----------
-- Comptes et contacts : visibles par toute l'équipe (évite les doublons), modifiables par le propriétaire ou un manager.
-- Opportunités et activités : visibles et modifiables par leur propriétaire/auteur ou un manager.
alter table public.profils enable row level security;
alter table public.comptes enable row level security;
alter table public.contacts enable row level security;
alter table public.opportunites enable row level security;
alter table public.activites enable row level security;

create policy profils_lecture on public.profils for select to authenticated using (public.est_actif() or id = auth.uid());
create policy profils_admin on public.profils for update to authenticated
  using (public.mon_role() = 'admin') with check (public.mon_role() = 'admin');

create policy comptes_lecture on public.comptes for select to authenticated using (public.est_actif());
create policy comptes_creation on public.comptes for insert to authenticated
  with check (public.est_actif() and (proprietaire_id = auth.uid() or public.est_manager()));
create policy comptes_modif on public.comptes for update to authenticated
  using (proprietaire_id = auth.uid() or public.est_manager())
  with check (proprietaire_id = auth.uid() or public.est_manager());
create policy comptes_suppr on public.comptes for delete to authenticated using (public.est_manager());

create policy contacts_lecture on public.contacts for select to authenticated using (public.est_actif());
create policy contacts_creation on public.contacts for insert to authenticated
  with check (public.est_actif() and (proprietaire_id = auth.uid() or public.est_manager()));
create policy contacts_modif on public.contacts for update to authenticated
  using (proprietaire_id = auth.uid() or public.est_manager())
  with check (proprietaire_id = auth.uid() or public.est_manager());
create policy contacts_suppr on public.contacts for delete to authenticated using (public.est_manager());

create policy opportunites_lecture on public.opportunites for select to authenticated
  using (public.est_actif() and (proprietaire_id = auth.uid() or public.est_manager()));
create policy opportunites_creation on public.opportunites for insert to authenticated
  with check (public.est_actif() and (proprietaire_id = auth.uid() or public.est_manager()));
create policy opportunites_modif on public.opportunites for update to authenticated
  using (proprietaire_id = auth.uid() or public.est_manager())
  with check (proprietaire_id = auth.uid() or public.est_manager());
create policy opportunites_suppr on public.opportunites for delete to authenticated using (public.est_manager());

create policy activites_lecture on public.activites for select to authenticated
  using (public.est_actif() and (auteur_id = auth.uid() or public.est_manager()));
create policy activites_creation on public.activites for insert to authenticated
  with check (public.est_actif() and auteur_id = auth.uid());
create policy activites_modif on public.activites for update to authenticated
  using (auteur_id = auth.uid() or public.est_manager())
  with check (auteur_id = auth.uid() or public.est_manager());
create policy activites_suppr on public.activites for delete to authenticated
  using (auteur_id = auth.uid() or public.est_manager());

-- Les fonctions internes ne sont pas appelables par les visiteurs anonymes.
revoke execute on function public.creer_profil() from public, anon, authenticated;
revoke execute on function public.mon_role(), public.est_manager(), public.est_actif() from public, anon;

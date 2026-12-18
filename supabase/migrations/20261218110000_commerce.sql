-- Module Commerce : comptes, contacts, besoins (table « opportunites ») alignés sur Boond.
-- L'état d'un besoin et le commercial responsable sont deux champs distincts.

-- ---------- Listes de valeurs (reprises de Boond) ----------
insert into public.listes (liste, code, libelle, ordre, boond_id) values
  ('statut_compte', 'prospect', 'Prospect', 10, '0'),
  ('statut_compte', 'lien_froid', 'Lien froid', 20, '2'),
  ('statut_compte', 'lien_moyen', 'Lien moyen', 30, '3'),
  ('statut_compte', 'client', 'Client', 40, '1'),
  ('statut_compte', 'partenaire', 'Partenaire', 50, '7'),
  ('statut_compte', 'fournisseur', 'Fournisseur', 60, '9'),
  ('statut_compte', 'archive', 'Archivé', 90, '8'),
  ('etat_besoin', 'besoin_identifie', 'Besoin identifié (pas urgent)', 5, '5'),
  ('etat_besoin', 'en_cours', 'En cours', 10, '0'),
  ('etat_besoin', 'selectionne', 'En cours & sélectionné', 20, '7'),
  ('etat_besoin', 'qualifie', 'En cours & qualifié', 30, '11'),
  ('etat_besoin', 'traite', 'En cours & traité', 40, '8'),
  ('etat_besoin', 'positionne', 'En cours & positionné', 50, '12'),
  ('etat_besoin', 'soutenance', 'En cours & soutenance', 60, '10'),
  ('etat_besoin', 'gagne', 'Gagné', 70, '1'),
  ('etat_besoin', 'soutenance_perdu', 'Soutenance et perdu', 80, '13'),
  ('etat_besoin', 'perdu', 'Perdu', 81, '2'),
  ('etat_besoin', 'abandonne', 'Abandonné', 82, '3'),
  ('etat_besoin', 'remplacement', 'Remplacement', 85, '6'),
  ('etat_besoin', 'reporte', 'Reporté', 88, '9'),
  ('etat_besoin', 'suspendu', 'Suspendu', 89, '4'),
  ('type_besoin', 'regie', 'Régie / assistance technique', 10, null),
  ('type_besoin', 'forfait', 'Forfait', 20, null),
  ('type_besoin', 'centre_services', 'Centre de services', 30, null),
  ('type_besoin', 'recrutement', 'Recrutement pour le client', 40, null),
  ('type_besoin', 'autre', 'Autre', 90, null),
  ('origine_besoin', 'prospection', 'Prospection', 0, '0'),
  ('origine_besoin', 'apporteur', 'Apporteur', 1, '1'),
  ('origine_besoin', 'collegue', 'Collègue', 2, '2'),
  ('origine_besoin', 'reseau', 'Réseau', 3, '3'),
  ('origine_besoin', 'appel_offres', 'Appel d''offres', 4, '4'),
  ('origine_besoin', 'appel_entrant', 'Appel entrant', 5, '5'),
  ('origine_besoin', 'client', 'Client', 6, '6'),
  ('origine_besoin', 'salon', 'Salon', 7, '7'),
  ('origine_besoin', 'google', 'Google', 8, '8'),
  ('origine_besoin', 'salezeo', 'Salezeo', 9, '9'),
  ('origine_besoin', 'linkhr', 'linkhr', 10, '10')
on conflict (liste, code) do nothing;

-- Les états « ouverts » d'un besoin (pour les filtres et les tableaux de bord)
create or replace function public.besoin_ouvert(etat text)
returns boolean language sql immutable as $$
  select etat in ('besoin_identifie', 'en_cours', 'selectionne', 'qualifie', 'traite', 'positionne', 'soutenance', 'remplacement')
$$;

-- ---------- Comptes ----------
alter table public.comptes drop constraint comptes_statut_check;
alter table public.comptes add constraint comptes_statut_check
  check (statut in ('prospect', 'lien_froid', 'lien_moyen', 'client', 'partenaire', 'fournisseur', 'archive'));
alter table public.comptes
  add column adresse text,
  add column code_postal text,
  add column pays text,
  add column telephone text,
  add column groupe text;

-- ---------- Contacts ----------
alter table public.contacts
  add column statut text not null default 'prospect'
    check (statut in ('prospect', 'lien_froid', 'lien_moyen', 'client', 'partenaire', 'fournisseur', 'archive')),
  add column service text,
  add column mobile text,
  add column boond_id text unique;
create index contacts_nom_trgm on public.contacts using gin ((public.sans_accent(lower(coalesce(prenom, '') || ' ' || nom))) extensions.gin_trgm_ops);

-- ---------- Besoins (opportunites) ----------
alter table public.opportunites drop constraint opportunites_etape_check;
alter table public.opportunites alter column etape set default 'en_cours';
alter table public.opportunites add constraint opportunites_etape_check check (etape in (
  'besoin_identifie', 'en_cours', 'selectionne', 'qualifie', 'traite', 'positionne', 'soutenance',
  'gagne', 'soutenance_perdu', 'perdu', 'abandonne', 'remplacement', 'reporte', 'suspendu'));
alter table public.opportunites drop constraint opportunites_type_affaire_check;
alter table public.opportunites add constraint opportunites_type_affaire_check
  check (type_affaire is null or type_affaire in ('regie', 'forfait', 'centre_services', 'recrutement', 'autre'));
alter table public.opportunites
  add column reference text unique,
  add column description text check (char_length(description) <= 20000),
  add column competences text[] not null default '{}',
  add column lieu text,
  add column teletravail text,
  add column demarrage_asap boolean not null default false,
  add column date_debut date,
  add column duree_mois int check (duree_mois between 0 and 120),
  add column date_reponse date,
  add column tjm_min numeric(10, 2) check (tjm_min >= 0),
  add column origine text,
  add column agence text,
  add column analyse_ia jsonb,
  add column boond_id text unique;
comment on column public.opportunites.tjm is 'TJM de vente maximum (€)';

-- Référence automatique « BES-000123 » si non fournie (les besoins repris de Boond gardent la leur)
create or replace function public.reference_besoin()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.reference is null or new.reference = '' then
    new.reference := 'BES-' || lpad(new.id::text, 6, '0');
  end if;
  return new;
end $$;
create trigger opportunites_reference before insert on public.opportunites
  for each row execute function public.reference_besoin();

-- Historique des changements d'état d'un besoin
create table public.besoin_etats (
  id bigint generated always as identity primary key,
  opportunite_id bigint not null references public.opportunites (id) on delete cascade,
  etape text not null,
  par uuid references public.profils (id) default auth.uid(),
  le timestamptz not null default now()
);
create index besoin_etats_opp on public.besoin_etats (opportunite_id, le desc);
create or replace function public.trace_etat_besoin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.etape is distinct from old.etape then
    insert into public.besoin_etats (opportunite_id, etape, par) values (new.id, new.etape, auth.uid());
  end if;
  return new;
end $$;
revoke execute on function public.trace_etat_besoin() from public, anon, authenticated;
create trigger opportunites_trace_etat after insert or update of etape on public.opportunites
  for each row execute function public.trace_etat_besoin();
alter table public.besoin_etats enable row level security;
create policy besoin_etats_lecture on public.besoin_etats for select to authenticated using (public.est_actif());

-- Les besoins sont visibles de toute l'équipe (commerciaux et recruteurs y travaillent ensemble) ;
-- modifiables par le commercial responsable, les recruteurs (état, positionnements) et les managers.
drop policy opportunites_lecture on public.opportunites;
create policy opportunites_lecture on public.opportunites for select to authenticated using (public.est_actif());
drop policy opportunites_modif on public.opportunites;
create policy opportunites_modif on public.opportunites for update to authenticated
  using (proprietaire_id = auth.uid() or public.est_recruteur())
  with check (proprietaire_id = auth.uid() or public.est_recruteur());

-- Les actions commerciales sur un compte ou un besoin restent visibles du commercial et des managers ;
-- celles sur un compte sont aussi visibles de toute l'équipe commerciale (suivi de la relation client).
drop policy activites_lecture on public.activites;
create policy activites_lecture on public.activites for select to authenticated
  using (public.est_actif() and (auteur_id = auth.uid() or public.est_manager()
         or (candidat_id is not null and public.est_recruteur())
         or (candidat_id is null and (compte_id is not null or opportunite_id is not null))));

-- ---------- Recherche ----------
create index comptes_nom_trgm on public.comptes using gin ((public.sans_accent(lower(nom))) extensions.gin_trgm_ops);
create index opportunites_etape on public.opportunites (etape);

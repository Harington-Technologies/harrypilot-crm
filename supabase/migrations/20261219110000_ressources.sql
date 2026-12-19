-- Module Ressources : les consultants et collaborateurs Harington.
-- Choix : chaque ressource s'appuie sur une fiche « candidat » qui porte son profil professionnel
-- (compétences, CV, expériences, vecteur). Le matching couvre donc candidats ET consultants, et un
-- candidat embauché garde tout son historique. Les données d'emploi vivent dans « ressources ».
-- L'état (en mission, intercontrat…) et les personnes (manager, RH) sont des champs distincts ;
-- le lieu n'est plus mélangé à l'état (Boond : « Intercontrat Tunis »).

insert into public.listes (liste, code, libelle, ordre, boond_id) values
  ('etat_ressource', 'pipe_arrivee', 'Arrivée prévue', 10, '5'),
  ('etat_ressource', 'en_mission', 'En mission', 20, '1'),
  ('etat_ressource', 'intercontrat', 'Intercontrat', 30, '2'),
  ('etat_ressource', 'conge', 'Congé longue durée', 40, '3'),
  ('etat_ressource', 'sortie', 'Sorti', 90, '0'),
  ('type_ressource', 'consultant_interne', 'Consultant interne', 10, '0'),
  ('type_ressource', 'consultant_externe', 'Consultant externe / sous-traitant', 20, '1'),
  ('type_ressource', 'ingenieur_affaires', 'Ingénieur d''affaires', 30, '2'),
  ('type_ressource', 'responsable_agence', 'Responsable d''agence', 40, '3'),
  ('type_ressource', 'directeur_agence', 'Directeur d''agence', 50, '4'),
  ('type_ressource', 'charge_recrutement', 'Chargé de recrutement', 60, '5'),
  ('type_ressource', 'support', 'Fonction support', 70, '7'),
  ('contrat', 'sous_traitance', 'Sous-traitance', 7, null)
on conflict (liste, code) do nothing;

create table public.ressources (
  id bigint generated always as identity primary key,
  candidat_id bigint not null unique references public.candidats (id) on delete restrict,
  boond_id text unique,
  type text not null default 'consultant_interne' check (type in
    ('consultant_interne', 'consultant_externe', 'ingenieur_affaires', 'responsable_agence', 'directeur_agence', 'charge_recrutement', 'support')),
  etat text not null default 'pipe_arrivee' check (etat in ('pipe_arrivee', 'en_mission', 'intercontrat', 'conge', 'sortie')),
  contrat text,
  agence text,
  manager_id uuid references public.profils (id),     -- commercial / manager du consultant
  rh_id uuid references public.profils (id),          -- référent RH
  email_pro text,
  date_entree date,
  date_sortie date,
  motif_sortie text,
  societe_portage text,                               -- sous-traitant : société du consultant
  intercontrat_depuis date,
  notes text check (char_length(notes) <= 8000),
  cree_par uuid references public.profils (id) default auth.uid(),
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now()
);
create index ressources_etat on public.ressources (etat);
create trigger ressources_modifie before update on public.ressources for each row execute function public.maj_modifie_le();

-- Données financières : réservées aux managers (directeur, admin)
create table public.ressource_couts (
  ressource_id bigint primary key references public.ressources (id) on delete cascade,
  cout_journalier numeric(10, 2) check (cout_journalier >= 0),   -- CJM / PRJ
  salaire_annuel numeric(12, 2) check (salaire_annuel >= 0),
  tjm_cible numeric(10, 2) check (tjm_cible >= 0),
  modifie_le timestamptz not null default now()
);
create trigger ressource_couts_modifie before update on public.ressource_couts for each row execute function public.maj_modifie_le();

-- Missions
create table public.missions (
  id bigint generated always as identity primary key,
  ressource_id bigint not null references public.ressources (id) on delete cascade,
  compte_id bigint references public.comptes (id) on delete set null,
  opportunite_id bigint references public.opportunites (id) on delete set null,
  titre text not null check (char_length(titre) between 1 and 300),
  date_debut date not null,
  date_fin_prevue date,
  date_fin_reelle date,
  tjm_vente numeric(10, 2) check (tjm_vente >= 0),
  lieu text,
  notes text,
  boond_id text unique,
  cree_par uuid references public.profils (id) default auth.uid(),
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now(),
  check (date_fin_prevue is null or date_fin_prevue >= date_debut),
  check (date_fin_reelle is null or date_fin_reelle >= date_debut)
);
create index missions_ressource on public.missions (ressource_id, date_debut desc);
create index missions_fin on public.missions (date_fin_prevue) where date_fin_reelle is null;
create trigger missions_modifie before update on public.missions for each row execute function public.maj_modifie_le();

-- L'état suit les missions : une mission en cours → « en mission » ; plus aucune → « intercontrat »
create or replace function public.etat_depuis_missions()
returns trigger language plpgsql security definer set search_path = public as $$
declare r bigint := coalesce(new.ressource_id, old.ressource_id); actives int;
begin
  select count(*) into actives from public.missions
  where ressource_id = r and date_debut <= current_date
    and coalesce(date_fin_reelle, date_fin_prevue, 'infinity'::date) >= current_date;
  if actives > 0 then
    update public.ressources set etat = 'en_mission', intercontrat_depuis = null
    where id = r and etat in ('pipe_arrivee', 'intercontrat');
  else
    update public.ressources set etat = 'intercontrat', intercontrat_depuis = current_date
    where id = r and etat = 'en_mission';
  end if;
  return null;
end $$;
revoke execute on function public.etat_depuis_missions() from public, anon, authenticated;
create trigger missions_etat after insert or update or delete on public.missions
  for each row execute function public.etat_depuis_missions();

-- Vue de pilotage : une ligne par ressource avec sa mission en cours et sa date de disponibilité
create view public.ressources_vue with (security_invoker = true) as
select r.*, c.prenom, c.nom, c.titre, c.ville, c.pays, c.competences, c.experience_annees, c.emails, c.telephones,
       m.id as mission_id, m.titre as mission_titre, m.date_debut as mission_debut, m.date_fin_prevue as mission_fin,
       m.tjm_vente as mission_tjm, co.id as mission_compte_id, co.nom as mission_client,
       case when r.etat = 'en_mission' then m.date_fin_prevue
            when r.etat in ('intercontrat') then current_date
            when r.etat = 'pipe_arrivee' then r.date_entree end as disponible_le,
       case when r.etat = 'intercontrat' then current_date - coalesce(r.intercontrat_depuis, current_date) end as jours_intercontrat
from public.ressources r
join public.candidats c on c.id = r.candidat_id
left join lateral (
  select * from public.missions mm
  where mm.ressource_id = r.id and mm.date_fin_reelle is null and mm.date_debut <= current_date + 30
  order by mm.date_debut desc limit 1
) m on true
left join public.comptes co on co.id = m.compte_id;

-- RLS
alter table public.ressources enable row level security;
alter table public.ressource_couts enable row level security;
alter table public.missions enable row level security;
create policy ressources_lecture on public.ressources for select to authenticated using (public.est_actif());
create policy ressources_creation on public.ressources for insert to authenticated with check (public.est_recruteur());
create policy ressources_modif on public.ressources for update to authenticated
  using (public.est_recruteur() or manager_id = auth.uid()) with check (public.est_recruteur() or manager_id = auth.uid());
create policy ressources_suppr on public.ressources for delete to authenticated using (public.mon_role() = 'admin');
create policy couts_managers on public.ressource_couts for all to authenticated
  using (public.est_manager()) with check (public.est_manager());
create policy missions_lecture on public.missions for select to authenticated using (public.est_actif());
create policy missions_gestion on public.missions for all to authenticated using (public.est_actif()) with check (public.est_actif());

-- Le candidat embauché passe à l'étape « embauché »
create or replace function public.candidat_embauche()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.candidats set etape = 'embauche' where id = new.candidat_id and etape <> 'embauche';
  return new;
end $$;
revoke execute on function public.candidat_embauche() from public, anon, authenticated;
create trigger ressources_candidat_embauche after insert on public.ressources
  for each row execute function public.candidat_embauche();

-- Matching : les consultants en intercontrat (ou bientôt libres) remontent en priorité, et les
-- consultants en mission longue / sortis ne sont pas proposés.
create or replace function public.candidats_proches(
  p_vecteur extensions.vector(1024),
  p_termes text,
  p_disponibilites text[] default null,
  p_experience_min int default null,
  p_limite int default 40
)
returns table (id bigint, rang_sens int, rang_mots int, score real)
language sql stable security invoker set search_path = public, extensions as $$
  with eligibles as (
    select c.*, r.etat as etat_ressource, rv.disponible_le
    from public.candidats c
    left join public.ressources r on r.candidat_id = c.id
    left join public.ressources_vue rv on rv.id = r.id
    where not c.ne_plus_contacter
      and (r.id is not null or c.etape not in ('refuse', 'desiste'))
      and (r.id is null or r.etat in ('intercontrat', 'pipe_arrivee')
           or (r.etat = 'en_mission' and rv.disponible_le <= current_date + 60))
      and (p_disponibilites is null or r.id is not null or c.disponibilite is null or c.disponibilite = any (p_disponibilites))
      and (p_experience_min is null or c.experience_annees is null or c.experience_annees >= p_experience_min)
  ),
  sens as (
    select e.id, row_number() over (order by e.embedding <=> p_vecteur) as r
    from eligibles e where p_vecteur is not null and e.embedding is not null
    order by e.embedding <=> p_vecteur limit 150
  ),
  mots as (
    select e.id, row_number() over (order by ts_rank_cd(e.recherche, q) desc) as r
    from eligibles e, (select public.requete_souple(p_termes) q) x
    where x.q is not null and e.recherche @@ x.q
    order by ts_rank_cd(e.recherche, x.q) desc limit 150
  )
  select coalesce(s.id, m.id), s.r::int, m.r::int,
         (coalesce(1.0 / (60 + s.r), 0) + coalesce(1.0 / (60 + m.r), 0)
          + case when e.etat_ressource = 'intercontrat' then 0.012 when e.etat_ressource is not null then 0.006 else 0 end)::real as score
  from sens s full join mots m on m.id = s.id
  join eligibles e on e.id = coalesce(s.id, m.id)
  order by 4 desc
  limit least(greatest(p_limite, 1), 100)
$$;

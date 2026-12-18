-- Positionnements : un candidat proposé sur un besoin client.
-- L'étape et la personne qui suit le positionnement (chargé RH) sont deux champs distincts
-- (dans Boond, les états « Solution RH – Sarra… » mélangeaient les deux).

insert into public.listes (liste, code, libelle, ordre, boond_id) values
  ('etape_positionnement', 'piste', 'Piste identifiée', 10, '11'),
  ('etape_positionnement', 'cv_envoye', 'CV envoyé', 20, '3'),
  ('etape_positionnement', 'presente_client', 'Présenté au client', 30, '4'),
  ('etape_positionnement', 'entretien_client', 'Entretien client', 40, null),
  ('etape_positionnement', 'gagne', 'Gagné', 50, '2'),
  ('etape_positionnement', 'refuse_client', 'Refusé par le client', 60, '1'),
  ('etape_positionnement', 'ecarte', 'Écarté en interne', 70, '12'),
  ('etape_positionnement', 'desiste', 'Désistement du candidat', 80, null)
on conflict (liste, code) do nothing;

create table public.positionnements (
  id bigint generated always as identity primary key,
  opportunite_id bigint not null references public.opportunites (id) on delete cascade,
  candidat_id bigint not null references public.candidats (id) on delete cascade,
  etape text not null default 'piste' check (etape in
    ('piste', 'cv_envoye', 'presente_client', 'entretien_client', 'gagne', 'refuse_client', 'ecarte', 'desiste')),
  responsable_id uuid references public.profils (id) default auth.uid(),   -- qui suit ce positionnement
  tjm_propose numeric(10, 2) check (tjm_propose >= 0),
  disponible_le date,
  commentaire text check (char_length(commentaire) <= 4000),
  score_ia int check (score_ia between 0 and 100),
  avis_ia jsonb,                                    -- extrait du matching (points forts, manques, questions)
  origine text not null default 'manuel' check (origine in ('manuel', 'matching', 'boond')),
  boond_id text unique,
  cree_par uuid references public.profils (id) default auth.uid(),
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now(),
  unique (opportunite_id, candidat_id)
);
create index positionnements_candidat on public.positionnements (candidat_id);
create index positionnements_etape on public.positionnements (etape);
create trigger positionnements_modifie before update on public.positionnements for each row execute function public.maj_modifie_le();

-- Historique des étapes
create table public.positionnement_etapes (
  id bigint generated always as identity primary key,
  positionnement_id bigint not null references public.positionnements (id) on delete cascade,
  etape text not null,
  par uuid references public.profils (id) default auth.uid(),
  le timestamptz not null default now()
);
create index positionnement_etapes_pos on public.positionnement_etapes (positionnement_id, le desc);

create or replace function public.suivi_positionnement()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.etape is distinct from old.etape then
    insert into public.positionnement_etapes (positionnement_id, etape, par) values (new.id, new.etape, auth.uid());
    -- Le besoin passe à « positionné » au premier profil proposé (sauf s'il est déjà plus avancé ou fermé)
    if new.etape in ('cv_envoye', 'presente_client', 'entretien_client') then
      update public.opportunites set etape = 'positionne'
      where id = new.opportunite_id and etape in ('besoin_identifie', 'en_cours', 'selectionne', 'qualifie', 'traite');
    end if;
    -- Contact avec le candidat : repousse sa date de conservation RGPD
    update public.candidats set derniere_interaction_le = now() where id = new.candidat_id;
  end if;
  return new;
end $$;
revoke execute on function public.suivi_positionnement() from public, anon, authenticated;
create trigger positionnements_suivi after insert or update of etape on public.positionnements
  for each row execute function public.suivi_positionnement();

-- RLS : commerciaux et recruteurs travaillent ensemble sur les positionnements
alter table public.positionnements enable row level security;
alter table public.positionnement_etapes enable row level security;
create policy positionnements_lecture on public.positionnements for select to authenticated using (public.est_actif());
create policy positionnements_creation on public.positionnements for insert to authenticated
  with check (public.est_actif() and cree_par = auth.uid());
create policy positionnements_modif on public.positionnements for update to authenticated
  using (public.est_actif()) with check (public.est_actif());
create policy positionnements_suppr on public.positionnements for delete to authenticated
  using (cree_par = auth.uid() or public.est_manager());
create policy positionnement_etapes_lecture on public.positionnement_etapes for select to authenticated using (public.est_actif());

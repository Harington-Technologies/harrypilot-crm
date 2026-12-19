-- E-mails envoyés depuis le CRM (par la boîte Outlook de l'utilisateur, via Microsoft Graph) : copie archivée.
create table public.emails_envoyes (
  id bigint generated always as identity primary key,
  positionnement_id bigint references public.positionnements (id) on delete set null,
  opportunite_id bigint references public.opportunites (id) on delete set null,
  candidat_id bigint references public.candidats (id) on delete set null,
  contact_id bigint references public.contacts (id) on delete set null,
  compte_id bigint references public.comptes (id) on delete set null,
  expediteur text not null,
  destinataires text[] not null check (cardinality(destinataires) between 1 and 50),
  copies text[] not null default '{}',
  objet text not null check (char_length(objet) between 1 and 500),
  corps text not null check (char_length(corps) <= 100000),
  pieces_jointes text[] not null default '{}',
  envoye_par uuid not null references public.profils (id) default auth.uid(),
  envoye_le timestamptz not null default now()
);
create index emails_opp on public.emails_envoyes (opportunite_id, envoye_le desc);
create index emails_candidat on public.emails_envoyes (candidat_id, envoye_le desc);
alter table public.emails_envoyes enable row level security;
create policy emails_lecture on public.emails_envoyes for select to authenticated using (public.est_actif());
create policy emails_creation on public.emails_envoyes for insert to authenticated
  with check (public.est_actif() and envoye_par = auth.uid());

-- Un e-mail archivé devient une action « présentation client » sur le besoin et le candidat
create or replace function public.email_vers_action()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.activites (type, sujet, compte_rendu, opportunite_id, compte_id, contact_id, candidat_id, auteur_id, fait, date_activite)
  values ('presentation_client', left(new.objet, 300), 'E-mail envoyé à ' || array_to_string(new.destinataires, ', '),
          new.opportunite_id, new.compte_id, new.contact_id, new.candidat_id, new.envoye_par, true, new.envoye_le);
  return new;
end $$;
revoke execute on function public.email_vers_action() from public, anon, authenticated;
create trigger emails_action after insert on public.emails_envoyes for each row execute function public.email_vers_action();

-- Profil créé à la première connexion Microsoft : prénom / nom repris de full_name
create or replace function public.creer_profil()
returns trigger language plpgsql security definer set search_path = public as $$
declare complet text := trim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''));
begin
  if lower(new.email) !~ '@(harington\.fr|harington\.eu|harington-it\.fr)$'
     and not exists (select 1 from public.adresses_autorisees a where a.email = lower(new.email)) then
    raise exception 'Adresse non autorisée : utilisez votre adresse Harington.';
  end if;
  insert into public.profils (id, email, prenom, nom)
  values (new.id, lower(new.email),
          coalesce(nullif(new.raw_user_meta_data ->> 'prenom', ''), nullif(split_part(complet, ' ', 1), '')),
          coalesce(nullif(new.raw_user_meta_data ->> 'nom', ''), nullif(trim(substr(complet, length(split_part(complet, ' ', 1)) + 1)), '')))
  on conflict (id) do nothing;
  return new;
end $$;
revoke execute on function public.creer_profil() from public, anon, authenticated;

-- Adresses hors domaine Harington autorisées à créer un compte (prestataires, développeurs…).
create table public.adresses_autorisees (
  email text primary key check (email = lower(email)),
  motif text,
  ajoute_le timestamptz not null default now()
);
alter table public.adresses_autorisees enable row level security;
create policy adresses_admin on public.adresses_autorisees for all to authenticated
  using (public.mon_role() = 'admin') with check (public.mon_role() = 'admin');

create or replace function public.creer_profil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(new.email) !~ '@(harington\.fr|harington\.eu|harington-it\.fr)$'
     and not exists (select 1 from public.adresses_autorisees a where a.email = lower(new.email)) then
    raise exception 'Adresse non autorisée : utilisez votre adresse Harington.';
  end if;
  insert into public.profils (id, email, prenom, nom)
  values (new.id, lower(new.email),
          nullif(new.raw_user_meta_data ->> 'prenom', ''),
          nullif(new.raw_user_meta_data ->> 'nom', ''))
  on conflict (id) do nothing;
  return new;
end $$;
revoke execute on function public.creer_profil() from public, anon, authenticated;

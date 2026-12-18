-- Matching besoin → profils : recherche hybride (sens + mots-clés), historique des recherches.

-- Requête plein texte tolérante (racine + début de mot, mots combinés en OU)
create or replace function public.requete_souple(q text)
returns tsquery language sql stable set search_path = public, extensions as $$
  select nullif(t, ''::tsquery) from (
    select to_tsquery('french', string_agg(m || ':* | ' || left(m, greatest(4, length(m) - 3)) || ':*', ' | ')) t
    from regexp_split_to_table(lower(public.sans_accent(coalesce(q, ''))), '[^a-z0-9]+') m
    where length(m) > 1) x
$$;

-- Candidats proches d'un besoin : fusion des classements « sens » (vecteur) et « mots-clés » (RRF).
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
    select c.* from public.candidats c
    where not c.ne_plus_contacter
      and c.etape not in ('refuse', 'desiste')
      and (p_disponibilites is null or c.disponibilite is null or c.disponibilite = any (p_disponibilites))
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
         (coalesce(1.0 / (60 + s.r), 0) + coalesce(1.0 / (60 + m.r), 0))::real as score
  from sens s full join mots m on m.id = s.id
  order by 4 desc
  limit least(greatest(p_limite, 1), 100)
$$;
revoke execute on function public.candidats_proches(extensions.vector, text, text[], int, int) from public, anon;
grant execute on function public.candidats_proches(extensions.vector, text, text[], int, int) to authenticated;

-- Historique des recherches de profils (réutilisable, rattachable plus tard à un besoin client)
create table public.matchings (
  id bigint generated always as identity primary key,
  besoin text not null check (char_length(besoin) between 10 and 20000),
  analyse_besoin jsonb,         -- besoin structuré par l'IA
  resultats jsonb,              -- classement expliqué
  opportunite_id bigint references public.opportunites (id) on delete set null,
  par uuid not null references public.profils (id) default auth.uid(),
  le timestamptz not null default now()
);
create index matchings_par on public.matchings (par, le desc);
alter table public.matchings enable row level security;
create policy matchings_lecture on public.matchings for select to authenticated
  using (public.est_actif() and (par = auth.uid() or public.est_recruteur()));
create policy matchings_creation on public.matchings for insert to authenticated
  with check (public.est_actif() and par = auth.uid());
create policy matchings_suppr on public.matchings for delete to authenticated
  using (par = auth.uid() or public.est_manager());

-- Candidats à (re)vectoriser : jamais vectorisés ou modifiés depuis
create index candidats_a_vectoriser on public.candidats (id) where embedding is null;

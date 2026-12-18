-- Recherche de candidats : plein texte (français, sans accents) + nom approchant + filtres.
-- security invoker : les règles RLS de la personne connectée s'appliquent.
create or replace function public.rechercher_candidats(
  q text default null,
  p_vivier bigint default null,
  p_etape text default null,
  p_disponibilite text default null,
  p_responsable uuid default null,
  p_inclure_exclus boolean default false,
  p_limite int default 50,
  p_decalage int default 0
)
returns table (
  id bigint, prenom text, nom text, titre text, ville text, pays text, etape text,
  disponibilite text, experience_annees int, competences text[], responsable_id uuid,
  ne_plus_contacter boolean, derniere_interaction_le timestamptz, pertinence real, total bigint
)
language sql stable security invoker set search_path = public, extensions as $$
  with requete as (
    -- Les mots sont combinés en OU : le classement fait le tri (« développeur spring » trouve
    -- « Développeuse Java Spring Boot »).
    -- Chaque mot : sa racine française + son début (sans les 3 dernières lettres), pour couvrir
    -- pluriels et féminins. Les mots vides (de, la, pour…) sont ignorés par le dictionnaire français.
    select (select nullif(t, ''::tsquery) from (
              select to_tsquery('french', string_agg(m || ':* | ' || left(m, greatest(4, length(m) - 3)) || ':*', ' | ')) t
              from regexp_split_to_table(lower(public.sans_accent(coalesce(q, ''))), '[^a-z0-9]+') m
              where length(m) > 1) x) as tsq,
           public.sans_accent(lower(coalesce(trim(q), ''))) as brut
  ),
  base as (
    select c.*, r.tsq, r.brut
    from public.candidats c, requete r
    where (p_inclure_exclus or not c.ne_plus_contacter)
      and (p_etape is null or c.etape = p_etape)
      and (p_disponibilite is null or c.disponibilite = p_disponibilite)
      and (p_responsable is null or c.responsable_id = p_responsable)
      and (p_vivier is null or exists (select 1 from public.candidat_viviers v
                                       where v.candidat_id = c.id and v.vivier_id = p_vivier))
      and ((r.tsq is null and r.brut = '')
           or c.recherche @@ r.tsq
           or (r.brut <> '' and public.sans_accent(lower(coalesce(c.prenom, '') || ' ' || c.nom)) % r.brut)
           or r.brut = any (select lower(e) from unnest(c.emails) e))
  )
  select b.id, b.prenom, b.nom, b.titre, b.ville, b.pays, b.etape, b.disponibilite, b.experience_annees,
         b.competences, b.responsable_id, b.ne_plus_contacter, b.derniere_interaction_le,
         (case when b.brut = '' then 0
               else coalesce(ts_rank_cd(b.recherche, b.tsq), 0)
                    + similarity(public.sans_accent(lower(coalesce(b.prenom, '') || ' ' || b.nom)), b.brut) end)::real,
         count(*) over ()
  from base b
  order by 14 desc, b.derniere_interaction_le desc
  limit least(greatest(p_limite, 1), 200) offset greatest(p_decalage, 0)
$$;

-- Compteurs du pipeline (une ligne par étape)
create or replace function public.compter_etapes(p_vivier bigint default null)
returns table (etape text, nombre bigint)
language sql stable security invoker set search_path = public as $$
  select c.etape, count(*) from public.candidats c
  where not c.ne_plus_contacter
    and (p_vivier is null or exists (select 1 from public.candidat_viviers v where v.candidat_id = c.id and v.vivier_id = p_vivier))
  group by c.etape
$$;

revoke execute on function public.rechercher_candidats(text, bigint, text, text, uuid, boolean, int, int) from public, anon;
revoke execute on function public.compter_etapes(bigint) from public, anon;
grant execute on function public.rechercher_candidats(text, bigint, text, text, uuid, boolean, int, int) to authenticated;
grant execute on function public.compter_etapes(bigint) to authenticated;

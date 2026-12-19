-- Vue des ressources : une mission dont la fin prévue est passée n'est plus « en cours ».
create or replace view public.ressources_vue with (security_invoker = true) as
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
    and coalesce(mm.date_fin_prevue, 'infinity'::date) >= current_date
  order by mm.date_debut desc limit 1
) m on true
left join public.comptes co on co.id = m.compte_id;

-- Recalcul quotidien des états (missions qui commencent ou se terminent d'elles-mêmes), 4 h 07 UTC.
create or replace function public.recalculer_etats_ressources()
returns void language sql security definer set search_path = public as $$
  with actives as (
    select distinct ressource_id from public.missions
    where date_debut <= current_date and coalesce(date_fin_reelle, date_fin_prevue, 'infinity'::date) >= current_date
  )
  , vers_mission as (
    update public.ressources r set etat = 'en_mission', intercontrat_depuis = null
    where r.etat in ('pipe_arrivee', 'intercontrat') and r.id in (select ressource_id from actives)
    returning r.id
  )
  update public.ressources r set etat = 'intercontrat', intercontrat_depuis = current_date
  where (r.etat = 'en_mission' and r.id not in (select ressource_id from actives))
     or (r.etat = 'pipe_arrivee' and r.date_entree <= current_date and r.id not in (select ressource_id from actives));
$$;
revoke execute on function public.recalculer_etats_ressources() from public, anon, authenticated;
select cron.schedule('etats-ressources', '7 4 * * *', 'select public.recalculer_etats_ressources()');

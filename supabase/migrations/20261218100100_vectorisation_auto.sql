-- Un profil modifié doit être revectorisé : on efface son vecteur, la tâche planifiée le recalcule.
create or replace function public.invalider_vecteur()
returns trigger language plpgsql set search_path = public as $$
begin
  if (new.titre, new.resume, new.competences, new.outils, new.domaines_activite, new.domaines_expertise, new.diplomes, new.experience_annees)
     is distinct from
     (old.titre, old.resume, old.competences, old.outils, old.domaines_activite, old.domaines_expertise, old.diplomes, old.experience_annees)
     and new.embedding is not distinct from old.embedding then
    new.embedding := null;
    new.embedding_le := null;
  end if;
  return new;
end $$;
create trigger candidats_invalider_vecteur before update on public.candidats
  for each row execute function public.invalider_vecteur();

create or replace function public.invalider_vecteur_experience()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.candidats set embedding = null, embedding_le = null
  where id = coalesce(new.candidat_id, old.candidat_id) and embedding is not null;
  return null;
end $$;
revoke execute on function public.invalider_vecteur_experience() from public, anon, authenticated;
create trigger experiences_invalider_vecteur after insert or update or delete on public.candidat_experiences
  for each row execute function public.invalider_vecteur_experience();

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Toutes les 5 minutes : vectorisation des profils nouveaux ou modifiés (fonction « vectoriser »).
-- La clé utilisée est la clé anon publique ; la fonction ne fait que rattraper les profils sans vecteur.
select cron.schedule('vectoriser-candidats', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://flwqbvvzxddyqlnlrvsn.supabase.co/functions/v1/vectoriser',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer <clé anon du projet>'),
    body := '{}'::jsonb, timeout_milliseconds := 120000)
  where exists (select 1 from public.candidats where embedding is null)
$$);

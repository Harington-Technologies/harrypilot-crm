-- Supprime toutes les données de démonstration (identifiant boond_id commençant par « demo- »).
-- À lancer avant l'import Boond. Les positionnements, expériences, langues, viviers, actions et
-- recherches liés partent avec leurs fiches (suppression en cascade).
delete from public.matchings where opportunite_id in (select id from public.opportunites where boond_id like 'demo-%');
delete from public.activites where opportunite_id in (select id from public.opportunites where boond_id like 'demo-%')
   or compte_id in (select id from public.comptes where boond_id like 'demo-%');
delete from public.ressources where boond_id like 'demo-%';
delete from public.opportunites where boond_id like 'demo-%';
delete from public.contacts where boond_id like 'demo-%';
delete from public.comptes where boond_id like 'demo-%';
delete from public.candidats where boond_id like 'demo-%';

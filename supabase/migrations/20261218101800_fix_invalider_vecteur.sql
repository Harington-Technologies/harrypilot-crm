-- La comparaison de vecteurs a besoin du schéma « extensions » (opérateurs pgvector).
alter function public.invalider_vecteur() set search_path = public, extensions;

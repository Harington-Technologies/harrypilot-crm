// Vectorise les profils candidats (Mistral « mistral-embed », 1024 dimensions) pour la recherche par le sens.
// Traite les candidats sans vecteur (nouveaux ou modifiés), par lots. Appelée toutes les 5 minutes par
// une tâche planifiée (pg_cron) et à la demande ; sans paramètre, elle ne fait que rattraper le retard.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const LOT = 32;          // profils par appel Mistral
const MAX_PAR_APPEL = 320;

// Texte représentatif d'un profil (ce qui compte pour le matching)
// deno-lint-ignore no-explicit-any
function texteProfil(c: any, exps: any[]) {
  const l = (a: string[] | null) => (a ?? []).join(', ');
  const parties = [
    c.titre && `Titre : ${c.titre}`,
    c.experience_annees != null && `Expérience : ${c.experience_annees} ans`,
    c.competences?.length && `Compétences : ${l(c.competences)}`,
    c.outils?.length && `Outils : ${l(c.outils)}`,
    c.domaines_activite?.length && `Métiers : ${l(c.domaines_activite)}`,
    c.domaines_expertise?.length && `Secteurs : ${l(c.domaines_expertise)}`,
    c.resume && `Résumé : ${c.resume}`,
    exps.length && 'Expériences :\n' + exps.map((e) =>
      `- ${e.poste ?? ''}${e.societe ? ' chez ' + e.societe : ''}${e.competences?.length ? ' (' + l(e.competences) + ')' : ''}${e.description ? ' : ' + String(e.description).slice(0, 400) : ''}`).join('\n'),
    c.diplomes?.length && `Formation : ${l(c.diplomes)}`,
  ].filter(Boolean);
  return parties.join('\n').slice(0, 7000) || `${c.prenom ?? ''} ${c.nom}`;
}

Deno.serve(async () => {
  const cle = Deno.env.get('MISTRAL_API_KEY');
  if (!cle) return new Response(JSON.stringify({ erreur: 'MISTRAL_API_KEY manquante' }), { status: 500 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  let traites = 0;
  const erreurs: string[] = [];

  while (traites < MAX_PAR_APPEL) {
    const { data: cands, error } = await db.from('candidats')
      .select('id, prenom, nom, titre, resume, competences, outils, domaines_activite, domaines_expertise, diplomes, experience_annees')
      .is('embedding', null).order('id').limit(LOT);
    if (error) { erreurs.push(error.message); break; }
    if (!cands?.length) break;

    const ids = cands.map((c) => c.id);
    const { data: exps } = await db.from('candidat_experiences')
      .select('candidat_id, poste, societe, competences, description, ordre').in('candidat_id', ids).order('ordre');
    const textes = cands.map((c) => texteProfil(c, (exps ?? []).filter((e) => e.candidat_id === c.id).slice(0, 8)));

    const r = await fetch('https://api.mistral.ai/v1/embeddings', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + cle, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'mistral-embed', input: textes }),
    });
    if (!r.ok) { erreurs.push('Mistral ' + r.status + ' ' + (await r.text()).slice(0, 200)); break; }
    const rep = await r.json();
    const maintenant = new Date().toISOString();
    for (let i = 0; i < cands.length; i++) {
      const v = rep.data?.[i]?.embedding;
      if (!v) continue;
      const u = await db.from('candidats').update({ embedding: JSON.stringify(v), embedding_le: maintenant }).eq('id', cands[i].id);
      if (u.error) erreurs.push(u.error.message);
    }
    traites += cands.length;
    if (cands.length < LOT) break;
  }
  const { count } = await db.from('candidats').select('id', { count: 'exact', head: true }).is('embedding', null);
  return new Response(JSON.stringify({ traites, restants: count, erreurs }), { headers: { 'Content-Type': 'application/json' } });
});

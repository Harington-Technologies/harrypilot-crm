// Matching besoin → meilleurs profils.
// 1. Claude structure le besoin (compétences indispensables, souhaitées, termes de recherche élargis…).
// 2. Mistral vectorise le besoin ; la base combine recherche par le sens et par mots-clés (candidats_proches).
// 3. Claude lit les ~30 meilleurs profils et rend un classement expliqué (score, points forts, manques, questions).
// Lecture avec les droits de la personne connectée (RLS) ; ouvert à tous les comptes actifs.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const MODELE = 'claude-sonnet-5-5';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { ...CORS, 'Content-Type': 'application/json' } });

const chaines = { type: 'array', items: { type: 'string' } };

const SCHEMA_BESOIN = {
  type: 'object',
  properties: {
    titre: { type: 'string', description: 'Intitulé court du poste recherché' },
    synthese: { type: 'string', description: 'Le besoin en 3 phrases, pour comparer avec des profils' },
    competences_indispensables: chaines,
    competences_souhaitees: chaines,
    termes_recherche: { ...chaines, description: 'Mots-clés élargis : synonymes, technologies voisines, intitulés de poste équivalents (25 maximum)' },
    experience_min: { type: 'integer', description: "Années d'expérience minimum, 0 si non précisé" },
    lieu: { type: 'string' },
    teletravail: { type: 'string' },
    langues: chaines,
    secteur: { type: 'string' },
    demarrage: { type: 'string', description: 'immediat, date ou vide' },
    tjm_max: { type: 'integer', description: '0 si non précisé' },
    tjm_min: { type: 'integer', description: '0 si non précisé' },
    date_debut: { type: 'string', description: 'AAAA-MM-JJ si une date est donnée, sinon vide' },
    duree_mois: { type: 'integer', description: 'Durée de la mission en mois, 0 si non précisé' },
    type_affaire: { type: 'string', enum: ['regie', 'forfait', 'centre_services', 'recrutement', 'autre', ''] },
    entreprise: { type: 'string', description: 'Société cliente finale si elle est nommée, sinon vide' },
    contact_nom: { type: 'string', description: "Prénom et nom de l'interlocuteur client s'il apparaît, sinon vide" },
    contact_email: { type: 'string' },
    contact_telephone: { type: 'string' },
    points_ambigus: { ...chaines, description: 'Questions à poser au client pour préciser le besoin' },
  },
  required: ['titre', 'synthese', 'competences_indispensables', 'competences_souhaitees', 'termes_recherche', 'experience_min',
    'lieu', 'teletravail', 'langues', 'secteur', 'demarrage', 'tjm_max', 'tjm_min', 'date_debut', 'duree_mois', 'type_affaire',
    'entreprise', 'contact_nom', 'contact_email', 'contact_telephone', 'points_ambigus'],
  additionalProperties: false,
};

const SCHEMA_CLASSEMENT = {
  type: 'object',
  properties: {
    classement: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          score: { type: 'integer', description: 'Adéquation au besoin, de 0 à 100' },
          verdict: { type: 'string', enum: ['excellent', 'bon', 'partiel', 'faible'] },
          points_forts: chaines,
          manques: chaines,
          questions_entretien: { ...chaines, description: '2 ou 3 questions pour vérifier les points incertains' },
          phrase: { type: 'string', description: "Une phrase qui résume pourquoi ce profil (ou pourquoi pas)" },
        },
        required: ['id', 'score', 'verdict', 'points_forts', 'manques', 'questions_entretien', 'phrase'],
        additionalProperties: false,
      },
    },
    conseil: { type: 'string', description: 'Conseil global au recruteur (ex. vivier trop faible, élargir à…)' },
  },
  required: ['classement', 'conseil'],
  additionalProperties: false,
};

async function claude(cle: string, system: string, contenu: string, schema: unknown, maxTokens: number) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': cle, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODELE, max_tokens: maxTokens, system,
      output_config: { format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: contenu }],
    }),
  });
  const rep = await r.json();
  if (!r.ok) throw new Error('Analyse IA impossible : ' + (rep?.error?.message ?? r.status));
  if (rep.stop_reason === 'max_tokens') throw new Error('Réponse IA coupée (trop longue).');
  return { donnees: JSON.parse(rep.content.find((b: { type: string }) => b.type === 'text').text), usage: rep.usage };
}

// deno-lint-ignore no-explicit-any
function ficheCourte(c: any, exps: any[], langues: any[], res: any) {
  const l = (a: string[] | null) => (a ?? []).slice(0, 25).join(', ');
  return [
    `### Candidat ${c.id} — ${[c.prenom, c.nom].filter(Boolean).join(' ')}`,
    res ? `CONSULTANT HARINGTON (salarié) — ${res.etat === 'intercontrat' ? `en INTERCONTRAT depuis ${res.jours_intercontrat ?? 0} jours, disponible tout de suite`
      : res.etat === 'en_mission' ? `en mission jusqu'au ${res.mission_fin ?? '?'}` : `arrivée prévue le ${res.date_entree ?? '?'}`}` : '',
    `Titre : ${c.titre ?? '—'} | Expérience : ${c.experience_annees ?? '?'} ans | Ville : ${c.ville ?? '?'} ${c.pays ?? ''}`,
    `Disponibilité : ${c.disponibilite ?? 'inconnue'} | Étape : ${c.etape} | TJM souhaité : ${c.tjm_souhaite_min ?? '?'}-${c.tjm_souhaite_max ?? '?'}`,
    `Compétences : ${l(c.competences)}`,
    c.outils?.length ? `Outils : ${l(c.outils)}` : '',
    c.domaines_expertise?.length ? `Secteurs : ${l(c.domaines_expertise)}` : '',
    langues.length ? `Langues : ${langues.map((x) => x.langue + (x.niveau ? ' ' + x.niveau : '')).join(', ')}` : '',
    c.resume ? `Résumé : ${String(c.resume).slice(0, 500)}` : '',
    exps.length ? 'Expériences récentes :\n' + exps.slice(0, 4).map((e) =>
      `- ${e.poste ?? ''}${e.societe ? ' chez ' + e.societe : ''} (${e.debut ?? '?'} → ${e.fin ?? 'aujourd’hui'}) ${l(e.competences)}`).join('\n') : '',
  ].filter(Boolean).join('\n');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const cleA = Deno.env.get('ANTHROPIC_API_KEY'), cleM = Deno.env.get('MISTRAL_API_KEY');
    if (!cleA) return json({ erreur: 'ANTHROPIC_API_KEY manquante.' }, 500);
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: actif } = await db.rpc('est_actif');
    if (!actif) return json({ erreur: 'Compte non autorisé.' }, 403);

    // analyse_seule : on structure le besoin sans chercher de profils (pré-remplissage d'un formulaire)
    const { besoin, disponibilites, nombre, opportunite_id, analyse_seule } = await req.json();
    if (!besoin || String(besoin).trim().length < 10) return json({ erreur: 'Décrivez le besoin (10 caractères minimum).' }, 400);
    const texteBesoin = String(besoin).slice(0, 20000);

    // 1. Besoin structuré
    const b = await claude(cleA,
      "Tu es l'assistant d'avant-vente d'Harington, ESN. Tu structures un besoin client (e-mail, fiche de poste, appel d'offres) pour chercher des consultants. N'invente rien ; laisse vide ce qui n'est pas dit. Pour termes_recherche, élargis intelligemment : synonymes français et anglais, technologies voisines, intitulés équivalents.",
      `<besoin>\n${texteBesoin}\n</besoin>`, SCHEMA_BESOIN, 3000);
    const analyse = b.donnees;
    if (analyse_seule) return json({ analyse, usage: { besoin: b.usage } });
    if (opportunite_id) await db.from('opportunites').update({ analyse_ia: analyse }).eq('id', opportunite_id);

    // 2. Candidats proches : sens (Mistral) + mots-clés
    let vecteur: number[] | null = null;
    if (cleM) {
      const r = await fetch('https://api.mistral.ai/v1/embeddings', {
        method: 'POST', headers: { Authorization: 'Bearer ' + cleM, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'mistral-embed', input: [
          `Titre : ${analyse.titre}\nCompétences : ${[...analyse.competences_indispensables, ...analyse.competences_souhaitees].join(', ')}\nSecteur : ${analyse.secteur}\n${analyse.synthese}`] }),
      });
      if (r.ok) vecteur = (await r.json()).data?.[0]?.embedding ?? null;
    }
    const termes = [analyse.titre, ...analyse.competences_indispensables, ...analyse.competences_souhaitees, ...analyse.termes_recherche].join(' ');
    const proches = await db.rpc('candidats_proches', {
      p_vecteur: vecteur ? JSON.stringify(vecteur) : null,
      p_termes: termes,
      p_disponibilites: Array.isArray(disponibilites) && disponibilites.length ? disponibilites : null,
      p_experience_min: analyse.experience_min > 1 ? analyse.experience_min - 1 : null, // une année de tolérance
      p_limite: 30,
    });
    if (proches.error) return json({ erreur: proches.error.message }, 500);
    const ids = (proches.data ?? []).map((x: { id: number }) => x.id);
    if (!ids.length) return json({ analyse, resultats: [], examines: 0, sens: !!vecteur, conseil: 'Aucun profil proche dans la base. Élargissez les critères ou lancez un sourcing.' });

    const [{ data: cands }, { data: exps }, { data: langues }, { data: ress }] = await Promise.all([
      db.from('candidats').select('id, prenom, nom, titre, ville, pays, experience_annees, disponibilite, etape, competences, outils, domaines_expertise, resume, tjm_souhaite_min, tjm_souhaite_max, derniere_interaction_le').in('id', ids),
      db.from('candidat_experiences').select('candidat_id, poste, societe, debut, fin, competences, ordre').in('candidat_id', ids).order('ordre'),
      db.from('candidat_langues').select('candidat_id, langue, niveau').in('candidat_id', ids),
      db.from('ressources_vue').select('id, candidat_id, etat, jours_intercontrat, mission_fin, date_entree').in('candidat_id', ids),
    ]);
    // deno-lint-ignore no-explicit-any
    const ressParCandidat = new Map((ress ?? []).map((r: any) => [r.candidat_id, r]));
    // deno-lint-ignore no-explicit-any
    const parId = new Map((cands ?? []).map((c: any) => [c.id, c]));
    const fiches = ids.filter((i: number) => parId.has(i)).map((i: number) => ficheCourte(parId.get(i),
      // deno-lint-ignore no-explicit-any
      (exps ?? []).filter((e: any) => e.candidat_id === i), (langues ?? []).filter((x: any) => x.candidat_id === i), ressParCandidat.get(i))).join('\n\n');

    // 3. Classement expliqué
    const c = await claude(cleA,
      "Tu es un recruteur senior d'Harington. Tu compares des profils à un besoin client et tu classes les meilleurs. Sois exigeant et factuel : une compétence indispensable absente fait baisser nettement le score. Tiens compte de la disponibilité, de la séniorité, du lieu et des langues. À adéquation proche, place devant les CONSULTANTS HARINGTON en intercontrat : ils sont déjà salariés et coûtent tant qu'ils n'ont pas de mission ; signale-le dans la phrase. Réponds en français. Ne cite que des faits présents dans les fiches. Dans les phrases et le conseil, désigne les personnes par leur prénom et leur nom, jamais par leur numéro.",
      `<besoin_structure>\n${JSON.stringify(analyse)}\n</besoin_structure>\n<besoin_original>\n${texteBesoin.slice(0, 6000)}\n</besoin_original>\n<profils>\n${fiches}\n</profils>\nClasse les ${Math.min(Number(nombre) || 10, 15)} profils les plus pertinents (moins s'il n'y en a pas assez de pertinents), du meilleur au moins bon.`,
      SCHEMA_CLASSEMENT, 8000);

    // deno-lint-ignore no-explicit-any
    const resultats = c.donnees.classement.filter((x: any) => parId.has(x.id)).map((x: any) => {
      const k = parId.get(x.id);
      const rs = ressParCandidat.get(x.id);
      return { ...x, prenom: k.prenom, nom: k.nom, titre: k.titre, ville: k.ville, disponibilite: k.disponibilite,
               ressource: rs ? { id: rs.id, etat: rs.etat, jours_intercontrat: rs.jours_intercontrat, mission_fin: rs.mission_fin } : null,
               experience_annees: k.experience_annees, etape: k.etape, derniere_interaction_le: k.derniere_interaction_le };
    });

    const enr = await db.from('matchings').insert({ besoin: texteBesoin, analyse_besoin: analyse, opportunite_id: opportunite_id ?? null,
      resultats: { resultats, conseil: c.donnees.conseil } }).select('id').single();
    return json({ id: enr.data?.id ?? null, analyse, resultats, conseil: c.donnees.conseil, examines: ids.length, sens: !!vecteur,
                  usage: { besoin: b.usage, classement: c.usage } });
  } catch (e) {
    return json({ erreur: String(e instanceof Error ? e.message : e) }, 500);
  }
});

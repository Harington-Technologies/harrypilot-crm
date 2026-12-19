// Rédige l'e-mail de présentation d'un candidat au client, pour un positionnement donné.
// Entrée : { positionnement_id, anonyme?: boolean, consigne?: string }. Sortie : { objet, corps }.
// L'envoi se fait ensuite depuis le navigateur, par la boîte Outlook de l'utilisateur (Microsoft Graph).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const MODELE = 'claude-sonnet-5-5';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { ...CORS, 'Content-Type': 'application/json' } });

const SCHEMA = {
  type: 'object',
  properties: {
    objet: { type: 'string', description: "Objet de l'e-mail, court" },
    corps: { type: 'string', description: 'Corps en texte brut, paragraphes séparés par une ligne vide, puces avec « - », sans signature' },
  },
  required: ['objet', 'corps'],
  additionalProperties: false,
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const cle = Deno.env.get('ANTHROPIC_API_KEY');
    if (!cle) return json({ erreur: 'ANTHROPIC_API_KEY manquante.' }, 500);
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: actif } = await db.rpc('est_actif');
    if (!actif) return json({ erreur: 'Compte non autorisé.' }, 403);

    const { positionnement_id, anonyme, consigne } = await req.json();
    const { data: p } = await db.from('positionnements')
      .select('*, candidat:candidats(*), besoin:opportunites(*, compte:comptes(nom), contact:contacts(prenom, nom, fonction))')
      .eq('id', positionnement_id).maybeSingle();
    if (!p) return json({ erreur: 'Positionnement introuvable.' }, 404);
    const c = p.candidat, b = p.besoin;
    const [{ data: exps }, { data: langues }, { data: moi }, { data: res }] = await Promise.all([
      db.from('candidat_experiences').select('poste, societe, debut, fin, competences, description').eq('candidat_id', c.id).order('ordre').limit(4),
      db.from('candidat_langues').select('langue, niveau').eq('candidat_id', c.id),
      db.from('profils').select('prenom, nom').eq('id', (await db.auth.getUser()).data.user?.id ?? '').maybeSingle(),
      db.from('ressources_vue').select('etat, mission_fin').eq('candidat_id', c.id).maybeSingle(),
    ]);
    const nomCandidat = anonyme
      ? `${(c.prenom ?? '').charAt(0)}. ${(c.nom ?? '').charAt(0)}.`.trim()
      : [c.prenom, c.nom].filter(Boolean).join(' ');

    const contexte = {
      besoin: { titre: b.titre, client: b.compte?.nom, description: (b.description ?? '').slice(0, 4000), competences: b.competences,
                lieu: b.lieu, demarrage: b.demarrage_asap ? 'ASAP' : b.date_debut },
      interlocuteur: b.contact ? { prenom: b.contact.prenom, nom: b.contact.nom, fonction: b.contact.fonction } : null,
      candidat: { nom_a_utiliser: nomCandidat, anonyme: !!anonyme, titre: c.titre, experience_annees: c.experience_annees, resume: c.resume,
                  competences: (c.competences ?? []).slice(0, 25), outils: c.outils, secteurs: c.domaines_expertise, ville: c.ville,
                  disponibilite: res ? (res.etat === 'intercontrat' ? 'immédiate (consultant Harington)' : res.mission_fin ? 'à partir du ' + res.mission_fin : null) : c.disponibilite,
                  langues, experiences: exps, consultant_harington: !!res },
      positionnement: { tjm_propose: p.tjm_propose, avis_ia: p.avis_ia },
      expediteur: moi ? [moi.prenom, moi.nom].filter(Boolean).join(' ') : null,
    };

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': cle, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODELE, max_tokens: 2000,
        system: "Tu rédiges, pour un commercial d'Harington (ESN), l'e-mail qui présente un profil à un client. Style : français professionnel, chaleureux mais direct, 120 à 200 mots, vouvoiement. Structure : salutation (« Bonjour » + prénom de l'interlocuteur s'il est connu), une phrase de contexte qui rappelle le besoin, 3 à 5 puces qui montrent l'adéquation (expérience, compétences demandées, secteur, disponibilité), le TJM seulement s'il est fourni, une proposition d'entretien, une formule de politesse courte. Ne mets pas de signature (elle est ajoutée ensuite). N'invente aucun fait. Si le candidat est anonyme, n'écris que ses initiales et ne cite ni ses employeurs nommés ni ses coordonnées. Mentionne que le CV est en pièce jointe.",
        output_config: { format: { type: 'json_schema', schema: SCHEMA } },
        messages: [{ role: 'user', content: `<contexte>\n${JSON.stringify(contexte)}\n</contexte>${consigne ? `\nConsigne du commercial : ${String(consigne).slice(0, 500)}` : ''}\nRédige l'e-mail.` }],
      }),
    });
    const rep = await r.json();
    if (!r.ok) return json({ erreur: 'Rédaction IA impossible : ' + (rep?.error?.message ?? r.status) }, 502);
    const sortie = JSON.parse(rep.content.find((x: { type: string }) => x.type === 'text').text);
    return json({ ...sortie, usage: rep.usage });
  } catch (e) {
    return json({ erreur: String(e instanceof Error ? e.message : e) }, 500);
  }
});

// Analyse d'un CV (PDF, Word .docx ou texte) par Claude → fiche candidat structurée.
// Entrée : { chemin } (fichier déjà déposé dans le bucket « cv ») et, facultatif, { cv_id } pour
// enregistrer le texte et le résultat sur la ligne candidat_cv.
// Sécurité : appel authentifié ; le fichier est lu avec les droits de la personne connectée (RLS),
// réservé aux recruteurs et managers. Aucune donnée sensible (naissance, nationalité, situation
// familiale, n° de sécurité sociale, photo) n'est extraite.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import JSZip from 'npm:jszip@3.10.1';
import { extractText, getDocumentProxy } from 'npm:unpdf@0.12.1';

const MODELE = 'claude-sonnet-5-5';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Schéma imposé à Claude (outil « fiche_candidat »)
const SCHEMA = {
  type: 'object',
  properties: {
    civilite: { type: 'string', enum: ['M.', 'Mme', ''] },
    prenom: { type: 'string' },
    nom: { type: 'string' },
    titre: { type: 'string', description: "Intitulé du profil, court, en français (ex. « Ingénieur QA automatisation »)" },
    resume: { type: 'string', description: 'Synthèse du profil en 3 à 5 phrases, en français, factuelle' },
    emails: { type: 'array', items: { type: 'string' } },
    telephones: { type: 'array', items: { type: 'string' } },
    linkedin: { type: 'string' },
    ville: { type: 'string' },
    code_postal: { type: 'string' },
    pays: { type: 'string' },
    zones_mobilite: { type: 'array', items: { type: 'string' } },
    experience_annees: { type: 'integer', description: "Années d'expérience professionnelle (hors stages courts), calculées depuis les dates ; 0 si inconnu" },
    competences: { type: 'array', items: { type: 'string' }, description: 'Compétences techniques et fonctionnelles, noms normalisés (Java, Spring Boot, Selenium, Gestion de projet…), sans doublon, 40 maximum, les plus importantes d’abord' },
    outils: { type: 'array', items: { type: 'string' }, description: 'Logiciels et outils (Jira, Git, SAP…)' },
    domaines_activite: { type: 'array', items: { type: 'string' }, description: 'Métiers : Développement, Recette / QA, Data, PMO, Infrastructure, Support…' },
    domaines_expertise: { type: 'array', items: { type: 'string' }, description: "Secteurs clients : Banque, Assurance, Énergie, Luxe, Télécom…" },
    diplomes: { type: 'array', items: { type: 'string' }, description: 'Format « AAAA - Diplôme - École »' },
    langues: { type: 'array', items: { type: 'object', properties: {
      langue: { type: 'string' }, niveau: { type: 'string', enum: ['scolaire', 'intermediaire', 'courant', 'maternel', ''] } },
      required: ['langue', 'niveau'], additionalProperties: false } },
    experiences: { type: 'array', items: { type: 'object', properties: {
      poste: { type: 'string' }, societe: { type: 'string' }, lieu: { type: 'string' },
      debut: { type: 'string', description: 'AAAA-MM' }, fin: { type: 'string', description: 'AAAA-MM, vide si poste actuel' },
      competences: { type: 'array', items: { type: 'string' } },
      description: { type: 'string', description: 'Missions et réalisations, en français, puces conservées' } },
      required: ['poste', 'societe', 'lieu', 'debut', 'fin', 'competences', 'description'], additionalProperties: false }, description: 'Du plus récent au plus ancien' },
    disponibilite: { type: 'string', enum: ['immediate', 'moins_1_mois', '1_3_mois', '3_mois', 'plus_3_mois', ''] },
    langue_du_cv: { type: 'string' },
    qualite: { type: 'string', description: 'Remarque courte si le CV est incomplet, illisible ou ambigu, sinon vide' },
  },
  required: ['civilite', 'prenom', 'nom', 'titre', 'resume', 'emails', 'telephones', 'linkedin', 'ville', 'code_postal', 'pays',
    'zones_mobilite', 'experience_annees', 'competences', 'outils', 'domaines_activite', 'domaines_expertise', 'diplomes',
    'langues', 'experiences', 'disponibilite', 'langue_du_cv', 'qualite'],
  additionalProperties: false,
};

const CONSIGNES = `Tu es l'assistant recrutement d'Harington, ESN française. Tu lis un CV et tu renvoies la fiche candidat au format JSON demandé.
Règles :
- N'invente rien : un champ absent du CV reste vide (chaîne vide, 0 ou liste vide).
- Rédige titre, résumé et descriptions en français, même si le CV est dans une autre langue ; garde les noms de technologies tels quels.
- Normalise les compétences (« JS » → « JavaScript », « Springboot » → « Spring Boot ») et supprime les doublons.
- Dates au format AAAA-MM (année seule → AAAA-01) ; « aujourd'hui », « present », « en cours » → fin vide.
- N'extrais JAMAIS : date ou lieu de naissance, âge, nationalité, situation familiale, numéro de sécurité sociale, photo, religion, santé.
- Les e-mails en minuscules ; les téléphones tels qu'écrits, indicatif compris.`;

// Les champs vides renvoyés par l'IA deviennent null (plus simple côté base).
function nettoyer(f: Record<string, any>) {
  for (const k of Object.keys(f)) if (f[k] === '') f[k] = null;
  if (f.experience_annees === 0) f.experience_annees = null;
  (f.experiences ?? []).forEach((x: Record<string, any>) => { for (const k of Object.keys(x)) if (x[k] === '') x[k] = null; });
  (f.langues ?? []).forEach((x: Record<string, any>) => { if (x.niveau === '') x.niveau = null; });
  return f;
}

async function texteDocx(octets: Uint8Array) {
  const zip = await JSZip.loadAsync(octets);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) return '';
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function base64(octets: Uint8Array) {
  let s = '';
  for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(s);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const cle = Deno.env.get('ANTHROPIC_API_KEY');
    if (!cle) return json({ erreur: "La clé ANTHROPIC_API_KEY n'est pas configurée." }, 500);

    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: recruteur } = await db.rpc('est_recruteur');
    if (!recruteur) return json({ erreur: 'Réservé aux recruteurs et managers.' }, 403);

    const { chemin, cv_id } = await req.json();
    if (!chemin || typeof chemin !== 'string') return json({ erreur: 'Chemin du fichier manquant.' }, 400);

    const fichier = await db.storage.from('cv').download(chemin);
    if (fichier.error || !fichier.data) return json({ erreur: 'Fichier introuvable ou non autorisé.' }, 404);
    const octets = new Uint8Array(await fichier.data.arrayBuffer());
    const nom = chemin.toLowerCase();

    // 1. Texte du CV
    let texte = '';
    let contenu: unknown[];
    if (nom.endsWith('.pdf')) {
      try {
        const pdf = await getDocumentProxy(octets);
        texte = (await extractText(pdf, { mergePages: true })).text as string;
      } catch (_) { texte = ''; }
    } else if (nom.endsWith('.docx')) {
      texte = await texteDocx(octets);
    } else if (nom.endsWith('.txt')) {
      texte = new TextDecoder().decode(octets);
    } else {
      return json({ erreur: 'Format non pris en charge : utilisez un PDF ou un Word .docx.' }, 415);
    }
    texte = (texte || '').replace(/\s+\n/g, '\n').trim();

    // PDF scanné (pas de texte) : on envoie le PDF lui-même, Claude le lit comme une image.
    if (texte.length < 200 && nom.endsWith('.pdf')) {
      contenu = [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64(octets) } },
        { type: 'text', text: 'Voici le CV. Remplis la fiche.' },
      ];
    } else {
      if (texte.length < 50) return json({ erreur: 'Le CV ne contient pas de texte lisible.' }, 422);
      contenu = [{ type: 'text', text: `<cv>\n${texte.slice(0, 60000)}\n</cv>\nRemplis la fiche.` }];
    }

    // 2. Analyse par Claude (sortie structurée imposée par l'outil)
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': cle, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODELE,
        max_tokens: 8000,
        system: CONSIGNES,
        output_config: { format: { type: 'json_schema', schema: SCHEMA } },
        messages: [{ role: 'user', content: contenu }],
      }),
    });
    const rep = await r.json();
    if (!r.ok) return json({ erreur: 'Analyse IA impossible : ' + (rep?.error?.message ?? r.status) }, 502);
    let fiche: Record<string, any>;
    try {
      fiche = JSON.parse(rep.content?.find((b: { type: string }) => b.type === 'text')?.text ?? '');
    } catch (_) {
      return json({ erreur: "L'IA n'a pas renvoyé de fiche lisible." }, 502);
    }
    if (rep.stop_reason === 'max_tokens') return json({ erreur: 'CV trop long : la fiche a été coupée.' }, 502);
    fiche = nettoyer(fiche);

    // 3. Doublons possibles : même e-mail, même téléphone ou même nom
    const emails = (fiche.emails ?? []).map((e: string) => e.toLowerCase());
    const doublons = new Map<number, { id: number; prenom: string; nom: string; titre: string; motif: string }>();
    const ajoute = (l: { id: number; prenom: string; nom: string; titre: string }[] | null, motif: string) =>
      (l ?? []).forEach((c) => { if (!doublons.has(c.id)) doublons.set(c.id, { ...c, motif }); });
    if (emails.length) ajoute((await db.from('candidats').select('id, prenom, nom, titre').overlaps('emails', emails).limit(5)).data, 'même e-mail');
    if ((fiche.telephones ?? []).length) ajoute((await db.from('candidats').select('id, prenom, nom, titre').overlaps('telephones', fiche.telephones).limit(5)).data, 'même téléphone');
    if (fiche.nom) {
      let q = db.from('candidats').select('id, prenom, nom, titre').ilike('nom', fiche.nom);
      if (fiche.prenom) q = q.ilike('prenom', fiche.prenom);
      ajoute((await q.limit(5)).data, 'même nom');
    }

    // 4. Enregistrement sur la ligne du CV si demandé
    if (cv_id) {
      await db.from('candidat_cv').update({ texte: texte || null, analyse_ia: fiche, analyse_ia_le: new Date().toISOString() }).eq('id', cv_id);
    }

    return json({ fiche, doublons: [...doublons.values()], texte: texte || null, modele: MODELE, usage: rep.usage });
  } catch (e) {
    return json({ erreur: 'Erreur inattendue : ' + String(e) }, 500);
  }
});

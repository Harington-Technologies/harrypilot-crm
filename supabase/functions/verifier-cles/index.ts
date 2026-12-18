// Vérifie que les clés IA sont présentes et valides, sans jamais les renvoyer.
// Appels gratuits : liste des modèles chez chaque fournisseur.
Deno.serve(async () => {
  async function tester(nom: string, url: string, entetes: (k: string) => Record<string, string>) {
    const k = Deno.env.get(nom);
    if (!k) return { present: false };
    try {
      const r = await fetch(url, { headers: entetes(k) });
      return { present: true, statut: r.status, valide: r.ok, debut: k.slice(0, 7) };
    } catch (e) {
      return { present: true, erreur: String(e) };
    }
  }
  const res = {
    anthropic: await tester('ANTHROPIC_API_KEY', 'https://api.anthropic.com/v1/models', (k) => ({ 'x-api-key': k, 'anthropic-version': '2023-06-01' })),
    mistral: await tester('MISTRAL_API_KEY', 'https://api.mistral.ai/v1/models', (k) => ({ Authorization: 'Bearer ' + k })),
  };
  return new Response(JSON.stringify(res), { headers: { 'Content-Type': 'application/json' } });
});

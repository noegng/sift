// Flux public : les coins dont le nom ou le symbole contient une insulte sont écartés (démo devant un jury).
// Le verdict n'en dépend pas : c'est un filtre d'affichage, pas un signal de risque.
const PATTERNS = [
  /n[i1!][gq]{2}/i, // insulte raciste et ses variantes leet
  /\bk[i1]ke/i,
  /\bch[i1]nk\b/i,
  /\bfag(g?[o0]t|s)?\b/i,
  /\bretard/i,
];

export function isOffensive(t: { name?: string | null; symbol?: string | null }): boolean {
  const text = `${t.name ?? ''} ${t.symbol ?? ''}`;
  return PATTERNS.some((p) => p.test(text));
}

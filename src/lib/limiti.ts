// Freno agli abusi: quante volte una stessa chiave (IP, email) può fare una
// cosa in un certo tempo. Il conto sta in memoria: il sito gira in un solo
// contenitore, e un riavvio che lo azzera non è un problema.

const MINUTO = 60_000;
const ORA = 60 * MINUTO;

export const LIMITI = {
  richiestaBreve: { max: 15, ms: 10 * MINUTO },
  richiestaGiorno: { max: 30, ms: 24 * ORA },
  richiestaEmail: { max: 6, ms: 24 * ORA },
  bozza: { max: 200, ms: 10 * MINUTO },
  accesso: { max: 10, ms: 15 * MINUTO },
  accessoEmail: { max: 40, ms: 15 * MINUTO },
  linkEmail: { max: 3, ms: ORA },
  linkIp: { max: 10, ms: ORA },
  candidatura: { max: 5, ms: ORA },
} as const;
export type Limite = keyof typeof LIMITI;

const colpi = new Map<string, { n: number; fine: number }>();
const MAX_CHIAVI = 20_000;

function pulisci(ora: number) {
  for (const [k, v] of colpi) if (v.fine <= ora) colpi.delete(k);
  // Ancora troppe: si buttano le più vecchie, la memoria non deve crescere.
  for (const k of colpi.keys()) {
    if (colpi.size < MAX_CHIAVI) break;
    colpi.delete(k);
  }
}

/** Conta un tentativo; falso se la chiave ha finito i suoi. Senza chiave non si limita. */
export function consenti(limite: Limite, chiave: string | null | undefined, ora = Date.now()): boolean {
  if (!chiave) return true;
  const { max, ms } = LIMITI[limite];
  const k = `${limite}:${chiave}`;
  const v = colpi.get(k);
  if (!v || v.fine <= ora) {
    if (colpi.size >= MAX_CHIAVI) pulisci(ora);
    colpi.set(k, { n: 1, fine: ora + ms });
    return true;
  }
  v.n += 1;
  return v.n <= max;
}

/** Azzera il conto, per esempio dopo un accesso riuscito. */
export function azzera(limite: Limite, chiave: string | null | undefined) {
  if (chiave) colpi.delete(`${limite}:${chiave}`);
}

/**
 * L'IP di chi chiama: l'ultimo valore di X-Forwarded-For, quello scritto dal
 * nostro proxy. I precedenti può averli inventati chi chiama.
 */
export function ipDi(h: Headers): string | null {
  return h.get("x-forwarded-for")?.split(",").pop()?.trim() || null;
}

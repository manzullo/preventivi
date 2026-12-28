// Cosa si offre a Google e cosa no.
//
// Le pagine magre restano online e i loro link si seguono, ma portano noindex
// e non entrano nella sitemap: migliaia di pagine quasi uguali abbassano il
// giudizio su tutto il sito (core update di novembre 2026). Appena una scheda
// prende una recensione, o un elenco arriva alla soglia, rientra da sola.
//
// Le soglie stanno in Impostazioni ("Google: quali pagine mostrare"). La
// stessa regola vale per il meta robots e per la sitemap: chi la chiama da una
// parte sola fa trovare a Google una pagina segnalata e insieme vietata.

import { db } from "@/lib/db";
import type { SeoSettings } from "@/lib/settings";

export type SchedaDaValutare = {
  description: string | null;
  reviewCount: number;
  claimed: boolean;
  verified: boolean;
};

/** Elenchi (categoria, città, categoria × città, regione, classifica): contano le schede. */
export function elencoIndicizzabile(schede: number, s: SeoSettings): boolean {
  return !s.noindexAttivo || schede >= s.minSchedeElenco;
}

/** Una scheda vale se ha recensioni, oppure un testo suo, oppure un titolare che la cura. */
export function schedaIndicizzabile(a: SchedaDaValutare, s: SeoSettings): boolean {
  if (!s.noindexAttivo || a.claimed || a.verified) return true;
  if (a.reviewCount >= s.minRecensioniScheda) return true;
  return (a.description?.trim().length ?? 0) >= s.minDescrizioneScheda;
}

/**
 * La pagina con tutte le recensioni di un professionista: con una o due
 * leggibili ripete la scheda. `leggibili` sono quelle con una riga loro, non
 * il totale dichiarato dalle fonti.
 */
export function recensioniIndicizzabili(a: SchedaDaValutare, leggibili: number, s: SeoSettings): boolean {
  return !s.noindexAttivo || (schedaIndicizzabile(a, s) && leggibili >= s.minRecensioniPagina);
}

export type Misura = { gruppo: string; totale: number; fuori: number };

const GRUPPI: Record<string, string> = {
  service_city: "Categoria × città",
  city: "Città",
  region: "Regioni",
  service: "Categorie",
  comparison: "Classifiche nazionali",
};

/** Quante pagine tocca la regola con queste soglie. Solo lettura. */
export async function misuraIndicizzazione(s: SeoSettings): Promise<Misura[]> {
  const [schede, leggibili, elenchi] = await Promise.all([
    db.agency.findMany({
      where: { published: true },
      select: { id: true, description: true, reviewCount: true, claimed: true, verified: true },
    }),
    recensioniLeggibili(),
    db.landingPage.findMany({ where: { published: true, kind: { in: Object.keys(GRUPPI) } }, select: { kind: true, resultCount: true } }),
  ]);
  const conRecensioni = schede.filter((a) => a.reviewCount > 0);
  const conta = (gruppo: string, esiti: boolean[]): Misura => ({ gruppo, totale: esiti.length, fuori: esiti.filter((ok) => !ok).length });
  return [
    conta("Schede", schede.map((a) => schedaIndicizzabile(a, s))),
    conta("Pagine recensioni", conRecensioni.map((a) => recensioniIndicizzabili(a, leggibili.get(a.id)?.quante ?? 0, s))),
    ...Object.entries(GRUPPI).map(([kind, nome]) =>
      conta(nome, elenchi.filter((p) => p.kind === kind).map((p) => elencoIndicizzabile(p.resultCount, s))),
    ),
  ];
}

/** Recensioni con una riga loro, per professionista pubblicato, e la data in cui è arrivata l'ultima. */
export async function recensioniLeggibili(): Promise<Map<string, { quante: number; ultima: Date | null }>> {
  const righe = await db.review.groupBy({
    by: ["agencyId"],
    where: { agency: { published: true } },
    _count: { _all: true },
    _max: { createdAt: true },
  });
  return new Map(righe.map((r) => [r.agencyId, { quante: r._count._all, ultima: r._max.createdAt }]));
}

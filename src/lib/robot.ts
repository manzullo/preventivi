// Robot: programmi che aprono le pagine ed eseguono il JavaScript (motori di
// ricerca, anteprime dei link, strumenti di controllo, browser senza schermo).
// Registrano una visita come una persona vera e gonfiano il traffico: prima
// di questo filtro il pannello contava più visite che pagine viste.
//
// Due livelli, con certezze diverse:
//
// 1. Robot riconosciuti: si presentano con il loro nome, o con una firma che
//    nessuna persona ha. Le loro visite non si salvano, e quelle già in
//    archivio non si contano.
// 2. Browser vecchi di anni che arrivano senza provenienza. I browser di oggi
//    si aggiornano da soli, quindi quasi sempre sono programmi (22-24/11/2026:
//    raffiche con Chrome 118-120). Qualche persona però può esserci: la visita
//    si salva e si toglie solo dai conteggi, così cambiando la regola i numeri
//    si ricalcolano anche all'indietro.

import type { Prisma } from "@/generated/prisma";

const PAROLE = [
  "bot", "crawl", "spider", "slurp", "headless", "lighthouse", "pagespeed", "preview",
  "facebookexternalhit", "google-inspectiontool", "googleother", "phantom", "puppeteer",
  "playwright", "selenium", "scrapy", "python", "curl", "wget", "go-http", "okhttp",
  "axios", "node-fetch", "httpclient", "java/",
  // Finto Chrome 99 (una versione esatta del marzo 2022): una visita ogni pochi
  // minuti giorno e notte, quasi tutto il traffico di dicembre 2026.
  "chrome/99.0.4844.51",
];

const perRegex = (s: string) => s.replace(/\./g, "\\.");

/** Lo stesso schema per JavaScript e per Postgres (`~*`). */
export const ROBOT_SQL = PAROLE.map(perRegex).join("|");
const ROBOT_RE = new RegExp(ROBOT_SQL, "i");

/** Vero se il browser dichiarato è un robot, o se non dichiara niente. */
export function eRobot(userAgent: string | null | undefined): boolean {
  return !userAgent || ROBOT_RE.test(userAgent);
}

/**
 * Le versioni che senza provenienza non si contano: fino alla 124, primavera
 * del 2024. Il limite va alzato ogni tanto, i browser invecchiano. Restano
 * fuori quelle su cui ci si ferma davvero: Chrome 109 è l'ultimo per Windows 7
 * e 8, Firefox 115 per i Mac vecchi.
 */
const PRIMA_VECCHIA = 60;
const ULTIMA_VECCHIA = 124;
const ANCORA_IN_USO = ["Chrome/109.", "Firefox/115."];
const VECCHI = ["Chrome", "Firefox"]
  .flatMap((b) => Array.from({ length: ULTIMA_VECCHIA - PRIMA_VECCHIA + 1 }, (_, i) => `${b}/${PRIMA_VECCHIA + i}.`))
  .filter((v) => !ANCORA_IN_USO.includes(v));

/** Schema Postgres (`~`) dei browser vecchi: da usare solo sulle visite senza provenienza. */
export const BROWSER_VECCHIO_SQL = VECCHI.map(perRegex).join("|");

/** Filtro Prisma: solo le visite di browser veri. */
export const visitaUmana: Prisma.VisitWhereInput = {
  userAgent: { not: null },
  NOT: [
    ...PAROLE.map((p) => ({ userAgent: { contains: p, mode: "insensitive" as const } })),
    { referrer: null, utmSource: null, gclid: null, OR: VECCHI.map((v) => ({ userAgent: { contains: v } })) },
  ],
};

// Robot: programmi che aprono le pagine ed eseguono il JavaScript (motori di
// ricerca, anteprime dei link, strumenti di controllo, browser senza schermo).
// Registrano una visita come una persona vera e gonfiano il traffico: prima
// di questo filtro il pannello contava più visite che pagine viste.
//
// Lo stesso elenco serve due volte: per non salvare le visite nuove dei robot
// e per togliere dal conteggio quelle già in archivio, che hanno il browser
// salvato in Visit.userAgent.

import type { Prisma } from "@/generated/prisma";

const PAROLE = [
  "bot", "crawl", "spider", "slurp", "headless", "lighthouse", "pagespeed", "preview",
  "facebookexternalhit", "google-inspectiontool", "googleother", "phantom", "puppeteer",
  "playwright", "selenium", "scrapy", "python", "curl", "wget", "go-http", "okhttp",
  "axios", "node-fetch", "httpclient", "java/",
];

/** Lo stesso schema per JavaScript e per Postgres (`~*`): solo lettere, `-` e `/`. */
export const ROBOT_SQL = PAROLE.join("|");
const ROBOT_RE = new RegExp(ROBOT_SQL, "i");

/** Vero se il browser dichiarato è un robot, o se non dichiara niente. */
export function eRobot(userAgent: string | null | undefined): boolean {
  return !userAgent || ROBOT_RE.test(userAgent);
}

/** Filtro Prisma: solo le visite di browser veri. */
export const visitaUmana: Prisma.VisitWhereInput = {
  userAgent: { not: null },
  NOT: PAROLE.map((p) => ({ userAgent: { contains: p, mode: "insensitive" as const } })),
};

// Il cookie del pannello: come si firma e come si legge. Sta da solo, senza
// database né next/headers, perché lo usa anche il proxy (src/proxy.ts).

import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "ma_admin";
// Senza "Ricordati di me" la sessione dura un giorno e il cookie sparisce alla
// chiusura del browser; con la spunta resta un anno su quel dispositivo.
export const TTL_BREVE_MS = 1000 * 60 * 60 * 24;
export const TTL_LUNGO_MS = 1000 * 60 * 60 * 24 * 365;

const secret = () => process.env.APP_SECRET || "dev-secret-change-me";

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("hex");
}

/** Cosa può fare ciascun ruolo. Chi non compare, non entra. */
export const RUOLI = {
  owner: "tutto, compresi utenti e impostazioni",
  editor: "schede, pagine, richieste e priorità",
  viewer: "solo lettura",
} as const;
export type Ruolo = keyof typeof RUOLI;

export type Sessione = { email: string; ruolo: Ruolo };

export function makeToken(email = "", ruolo: Ruolo = "owner", ttlMs = TTL_BREVE_MS): string {
  // L'email viaggia codificata: nel cookie non devono finire punti extra che
  // spezzerebbero il conteggio delle parti.
  const p = `admin.${Buffer.from(email).toString("base64url")}.${ruolo}.${Date.now() + ttlMs}`;
  return `${p}.${sign(p)}`;
}

/** Sessione valida, oppure niente. Vale anche per i cookie del vecchio formato. */
export function leggiToken(t: string | undefined): Sessione | null {
  if (!t) return null;
  const i = t.lastIndexOf(".");
  if (i < 0) return null;
  const p = t.slice(0, i);
  const sig = t.slice(i + 1);
  const want = sign(p);
  if (want.length !== sig.length || !timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;

  const parti = p.split(".");
  // Formato vecchio, "admin.<scadenza>": vale ancora, ed è del proprietario.
  if (parti.length === 2) {
    const exp = Number(parti[1]);
    return exp && exp > Date.now() ? { email: process.env.ADMIN_EMAIL ?? "", ruolo: "owner" } : null;
  }
  if (parti.length !== 4) return null;
  const exp = Number(parti[3]);
  if (!exp || exp < Date.now()) return null;
  const ruolo = parti[2] as Ruolo;
  if (!(ruolo in RUOLI)) return null;
  return { email: Buffer.from(parti[1], "base64url").toString("utf8"), ruolo };
}

export function verifyToken(t: string | undefined): boolean {
  return leggiToken(t) !== null;
}

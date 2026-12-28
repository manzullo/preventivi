// Accesso al pannello: utenti con ruolo nella tabella AdminUser, più le
// credenziali in variabile d'ambiente come porta di servizio del proprietario.
// La sessione è un cookie firmato che porta email e ruolo; a ogni richiesta si
// controlla in tabella che l'utente sia ancora attivo.

import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { ADMIN_COOKIE, RUOLI, leggiToken, type Ruolo, type Sessione } from "./sessione-token";

export { ADMIN_COOKIE, RUOLI, TTL_BREVE_MS, TTL_LUNGO_MS, leggiToken, makeToken, verifyToken, type Ruolo, type Sessione } from "./sessione-token";

function same(a: string, b: string): boolean {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * Controlla le credenziali: prima gli utenti in tabella, poi le variabili
 * d'ambiente. Quelle restano come porta di servizio del proprietario, utile
 * quando il database non ha ancora nessun utente o si perde l'accesso.
 */
export async function checkCredentials(email: string, pw: string): Promise<Sessione | null> {
  const mail = email.trim().toLowerCase();
  if (!mail || !pw) return null;

  const u = await db.adminUser.findUnique({ where: { email: mail } });
  if (u && u.active && verifyPassword(pw, u.password)) {
    await db.adminUser.update({ where: { id: u.id }, data: { lastLogin: new Date() } });
    return { email: u.email, ruolo: (u.role in RUOLI ? u.role : "viewer") as Ruolo };
  }
  if (u) return null; // utente noto ma password sbagliata: non si prova altro

  const wantEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const wantPw = process.env.ADMIN_PASSWORD || "";
  if (!wantEmail || !wantPw) return null;
  return same(wantEmail, mail) && same(wantPw, pw) ? { email: wantEmail, ruolo: "owner" } : null;
}

export async function sessione(): Promise<Sessione | null> {
  const c = await cookies();
  const s = leggiToken(c.get(ADMIN_COOKIE)?.value);
  if (!s) return null;
  // Il cookie può durare un anno: se l'utente è stato spento o ha cambiato
  // ruolo vale la tabella, non quello che c'era scritto all'accesso.
  const email = s.email.trim().toLowerCase();
  const u = email ? await db.adminUser.findUnique({ where: { email }, select: { active: true, role: true } }) : null;
  if (u) return u.active ? { email, ruolo: (u.role in RUOLI ? u.role : "viewer") as Ruolo } : null;
  // Fuori tabella resta solo il proprietario delle variabili d'ambiente.
  const proprietario = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  return proprietario && email === proprietario && s.ruolo === "owner" ? s : null;
}

export async function isAdmin(): Promise<boolean> {
  return (await sessione()) !== null;
}

/**
 * Da chiamare in OGNI pagina del pannello, prima di leggere i dati. Il
 * controllo nel layout non basta: Next disegna layout e pagina in parallelo e
 * la risposta di redirect conterrebbe già i dati della pagina.
 */
export async function requireAdmin(): Promise<Sessione> {
  const s = await sessione();
  if (!s) redirect("/admin/login/");
  return s;
}

/** Pagine riservate a certi ruoli: chi non ce l'ha torna alla dashboard. */
export async function requireRuolo(...ruoli: Ruolo[]): Promise<Sessione> {
  const s = await requireAdmin();
  if (!ruoli.includes(s.ruolo)) redirect("/admin/?msg=" + encodeURIComponent("Non hai i permessi per quella sezione"));
  return s;
}

/** Chi guarda e basta non deve poter salvare: si usa prima di ogni scrittura. */
export async function requireScrittura(): Promise<Sessione> {
  return requireRuolo("owner", "editor");
}

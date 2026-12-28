// Quello che arriva dal modulo è scritto da chiunque: qui si riduce ai campi
// che il modulo ha davvero, con tipi e lunghezze giuste, prima di usarlo.

import type { Answers, Contact, PublicForm } from "./schema";

const MAX_TESTO = 4000;
const MAX_CONTATTO = 300;

const oggetto = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Solo le risposte ai passi del modulo, più il professionista scelto nella pagina di partenza. */
export function pulisciRisposte(form: PublicForm, raw: unknown): Answers {
  const chiavi = new Set([...form.steps.map((s) => s.key), "professionista"]);
  const out: Answers = {};
  for (const [k, v] of Object.entries(oggetto(raw))) {
    if (!chiavi.has(k)) continue;
    if (typeof v === "string") out[k] = v.slice(0, MAX_TESTO + 1);
    else if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === "string").slice(0, 40).map((x) => x.slice(0, 200));
  }
  return out;
}

/** Solo i campi del passo contatti, il prefisso del telefono e il consenso. */
export function pulisciContatti(form: PublicForm, raw: unknown): Contact {
  const chiavi = new Set(["consenso"]);
  for (const s of form.steps) {
    if (s.config.type !== "contact") continue;
    for (const f of s.config.fields) {
      chiavi.add(f.key);
      if (f.type === "tel") chiavi.add(`${f.key}_prefisso`);
    }
  }
  const out: Contact = {};
  for (const [k, v] of Object.entries(oggetto(raw))) if (chiavi.has(k) && typeof v === "string") out[k] = v.trim().slice(0, MAX_CONTATTO);
  return out;
}

/** I valori già noti dalla pagina di partenza, come testo corto. */
export function pulisciPrecompilati(form: PublicForm, raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(pulisciRisposte(form, raw))) if (typeof v === "string") out[k] = v.slice(0, 200);
  return out;
}

/** Il corpo della richiesta, se è JSON e non è spropositato. */
export async function leggiCorpo(req: Request, max = 64_000): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return null;
  const testo = await req.text().catch(() => "");
  if (!testo || testo.length > max) return null;
  try {
    const v: unknown = JSON.parse(testo);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

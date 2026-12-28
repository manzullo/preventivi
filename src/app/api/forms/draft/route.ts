// Bozze del form (lead parziali): upsert a ogni passo, lettura per riprendere.
// Nome, email e telefono si conservano solo dopo la spunta del consenso.
import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { consenti, ipDi } from "@/lib/limiti";
import { percorsoPubblico } from "@/lib/percorso-pubblico";
import { getPublicForm } from "@/modules/leadforms/forms";
import { leggiCorpo, pulisciContatti, pulisciRisposte } from "@/modules/leadforms/ingresso";

export const dynamic = "force-dynamic";

// La sessione è un codice casuale lungo: fa da chiave della bozza. Codici corti
// si indovinerebbero.
const SESSIONE_RE = /^[A-Za-z0-9._-]{20,80}$/;
const testo = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : undefined);
const no = (status: number) => NextResponse.json({ ok: false }, { status });
const NIENTE_CACHE = { headers: { "Cache-Control": "no-store" } };

export async function GET(req: Request) {
  const u = new URL(req.url);
  const formSlug = u.searchParams.get("form") ?? "";
  const sessionId = u.searchParams.get("session") ?? "";
  if (!formSlug || !SESSIONE_RE.test(sessionId)) return no(400);
  if (!consenti("bozza", ipDi(req.headers))) return no(429);
  const form = await db.form.findUnique({ where: { slug: formSlug }, select: { id: true } });
  if (!form) return no(404);
  const d = await db.formDraft.findUnique({ where: { formId_sessionId: { formId: form.id, sessionId } } });
  if (!d || d.converted) return NextResponse.json({ ok: true, draft: null }, NIENTE_CACHE);
  return NextResponse.json({ ok: true, draft: { answers: d.answers, contact: d.contact, lastStepKey: d.lastStepKey } }, NIENTE_CACHE);
}

export async function POST(req: Request) {
  const b = await leggiCorpo(req);
  const slug = testo(b?.formSlug, 100);
  const sessionId = testo(b?.sessionId, 100);
  if (!b || !slug || !sessionId || !SESSIONE_RE.test(sessionId)) return no(400);
  if (!consenti("bozza", ipDi(req.headers))) return no(429);
  const form = await getPublicForm(slug);
  if (!form) return no(404);

  const contatti = pulisciContatti(form, b.contact);
  const dati = {
    answers: pulisciRisposte(form, b.answers) as Prisma.InputJsonValue,
    // Senza consenso (o se la spunta viene tolta) i contatti si cancellano.
    contact: contatti.consenso === "1" ? (contatti as Prisma.InputJsonValue) : Prisma.DbNull,
    lastStepKey: testo(b.lastStepKey, 60),
  };
  const dove = { formId: form.id, sessionId };
  // Una bozza già inviata non si riapre: il salvataggio in ritardo del browser
  // rimetterebbe i contatti dopo l'invio.
  const { count } = await db.formDraft.updateMany({ where: { ...dove, converted: false }, data: dati });
  if (count === 0) await db.formDraft.createMany({ data: [{ ...dove, ...dati, clientId: testo(b.clientId, 80), landingPath: percorsoPubblico(testo(b.landingPath, 300)) }], skipDuplicates: true });
  return NextResponse.json({ ok: true });
}

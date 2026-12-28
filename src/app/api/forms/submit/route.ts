import { NextResponse } from "next/server";
import { ipDi } from "@/lib/limiti";
import { leggiCorpo } from "@/modules/leadforms/ingresso";
import { submitForm } from "@/modules/leadforms/submit";

export const dynamic = "force-dynamic";

const testo = (v: unknown, max = 500) => (typeof v === "string" && v ? v.slice(0, max) : undefined);

export async function POST(req: Request) {
  const body = await leggiCorpo(req);
  const formSlug = testo(body?.formSlug, 100);
  if (!body || !formSlug || !body.answers || typeof body.answers !== "object" || !body.contact || typeof body.contact !== "object") {
    return NextResponse.json({ ok: false, error: "Richiesta non valida" }, { status: 400 });
  }
  const result = await submitForm({
    formSlug,
    answers: body.answers,
    contact: body.contact,
    prefilled: body.prefilled,
    visitId: testo(body.visitId, 60),
    sessionId: testo(body.sessionId, 80),
    tracking: body.tracking && typeof body.tracking === "object" ? body.tracking : undefined,
    clientId: testo(body.clientId, 80),
    landingPath: testo(body.landingPath),
    honeypot: testo(body.honeypot),
    ip: ipDi(req.headers),
    userAgent: req.headers.get("user-agent") ?? undefined,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : result.status });
}

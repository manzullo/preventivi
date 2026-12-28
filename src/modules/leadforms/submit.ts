// Submit: valida contro gli step, crea Submission + Lead, attribuisce la
// visita, accoda l'upload conversione, chiama il webhook. La conversione
// client-side NON parte qui: parte su /grazie/ con il lead_id (niente race
// condition con il redirect).

import { Prisma } from "@/generated/prisma";
import { firma, valoreGrazie } from "@/lib/crypto";
import { db } from "@/lib/db";
import { consenti } from "@/lib/limiti";
import { percorsoPubblico } from "@/lib/percorso-pubblico";
import { BASE_URL, paths } from "@/lib/site";
import { getPublicForm } from "./forms";
import { pulisciContatti, pulisciPrecompilati, pulisciRisposte } from "./ingresso";
import {
  EMAIL_RE,
  PHONE_RE,
  contaCifre,
  stepVisible,
  type Answers,
  type Contact,
  type PublicForm,
  type StepConfig,
} from "./schema";
import { hashIp, type VisitInput } from "./tracking";
import { sendBuyerConfirmation } from "@/modules/notify/buyer";
import { dispatchNotifications } from "@/modules/notify/dispatch";
import { enqueueUploads, processUploads } from "@/modules/ads/uploads";

export type SubmitInput = {
  formSlug: string;
  // Come arrivano dal browser: li ripulisce submitForm (vedi ingresso.ts).
  answers: unknown;
  contact: unknown;
  prefilled?: unknown;
  visitId?: string;
  sessionId?: string;
  tracking?: Partial<VisitInput>;
  clientId?: string;
  landingPath?: string;
  honeypot?: string;
  ip?: string | null;
  userAgent?: string;
};

export type SubmitResult =
  | { ok: true; leadId: string; redirect: string }
  | { ok: false; status: number; error: string; fields?: Record<string, string> };

function hasValue(v: unknown): boolean {
  if (v === undefined || v === null) return false;
  if (Array.isArray(v)) return v.length > 0;
  return String(v).trim() !== "";
}

function validateAgainst(form: PublicForm, answers: Answers, contact: Contact, prefilled: Record<string, string>) {
  const fields: Record<string, string> = {};
  for (const s of form.steps) {
    const c: StepConfig = s.config;
    if (!stepVisible(c, answers, prefilled, s.key)) continue;
    if (c.type === "contact") {
      for (const f of c.fields) {
        const v = (contact[f.key] ?? "").trim();
        if (f.required && !v) fields[f.key] = "Campo obbligatorio";
        else if (v && f.type === "email" && !EMAIL_RE.test(v)) fields[f.key] = "Email non valida";
        else if (v && f.type === "tel" && (!PHONE_RE.test(v) || contaCifre(v) < 6)) fields[f.key] = "Telefono non valido";
      }
      // La casella c'è sempre: senza consenso la richiesta non si può girare a nessuno.
      if (contact.consenso !== "1") fields.consenso = "Serve il consenso per essere ricontattato.";
      continue;
    }
    if (c.required && !hasValue(answers[s.key])) fields[s.key] = "Risposta mancante";
    if (c.type === "textarea" && typeof answers[s.key] === "string") {
      const len = (answers[s.key] as string).length;
      if (len > c.maxLength) fields[s.key] = `Massimo ${c.maxLength} caratteri`;
    }
  }
  // Le risposte a scelta chiusa devono essere fra quelle offerte, anche quando
  // arrivano dall'indirizzo. Fa eccezione il lavoro: dalle pagine "Riparazione
  // caldaia a Roma" arriva come testo e può non essere fra i più cercati.
  for (const s of form.steps) {
    const c = s.config;
    if (fields[s.key] || !hasValue(answers[s.key]) || !("options" in c) || c.options.length === 0) continue;
    // Servizio e città si cercano in tabella più sotto: l'elenco mostra solo i
    // capoluoghi, ma dalle pagine dei comuni piccoli arriva il comune.
    if (c.type === "select" && c.source) continue;
    const valide = new Set(c.options.map((o) => o.value));
    if ([answers[s.key]].flat().some((v) => !valide.has(String(v)))) fields[s.key] = "Scegli una delle risposte proposte";
  }
  return fields;
}

/**
 * Lo stesso invio ripetuto (doppio tocco, rete caduta dopo l'invio, tasto
 * indietro): si restituisce la richiesta già registrata. Vale solo per la stessa
 * sessione: altrimenti basterebbe conoscere un'email per avere il link.
 */
async function giaInviata(sessionId: string | undefined, formId: string, l: { email?: string; phone?: string; serviceId?: string; cityId?: string; description?: string }): Promise<string | null> {
  if (!sessionId) return null;
  const eventi = await db.analyticsEvent.findMany({
    where: { type: "form_submit", formId, sessionId, createdAt: { gte: new Date(Date.now() - 10 * 60_000) } },
    select: { meta: true },
    take: 5,
  });
  const ids = eventi.map((e) => (e.meta as { leadId?: string } | null)?.leadId).filter((x): x is string => Boolean(x));
  if (!ids.length) return null;
  const uguale = await db.lead.findFirst({
    where: { id: { in: ids }, email: l.email ?? null, phone: l.phone ?? null, serviceId: l.serviceId ?? null, cityId: l.cityId ?? null, description: l.description ?? null },
    select: { id: true },
  });
  return uguale?.id ?? null;
}

/** Dove va il browser dopo l'invio. La firma va solo alla nostra pagina, mai a un altro sito. */
function indirizzoFinale(redirectUrl: string | undefined, leadId: string): string {
  const base = redirectUrl || paths.thanks();
  const nostra = /^\/(?!\/)/.test(base) || base.startsWith(`${BASE_URL}/`);
  return `${base}${base.includes("?") ? "&" : "?"}lead=${leadId}${nostra ? `&k=${encodeURIComponent(firma(valoreGrazie(leadId)))}` : ""}`;
}

const str = (v: unknown, max = 500): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : Array.isArray(v) && v.length ? v.join(", ").slice(0, max) : undefined;

export async function submitForm(input: SubmitInput): Promise<SubmitResult> {
  if (input.honeypot) return { ok: false, status: 400, error: "Richiesta non valida" };

  const form = await getPublicForm(input.formSlug, { interno: true });
  if (!form) return { ok: false, status: 404, error: "Form non trovato" };

  const troppe = { ok: false as const, status: 429, error: "Hai già inviato diverse richieste: riprova più tardi." };
  if (!consenti("richiestaBreve", input.ip)) return troppe;

  const prefilled = pulisciPrecompilati(form, input.prefilled);
  const answers: Answers = { ...prefilled, ...pulisciRisposte(form, input.answers) };
  const contact = pulisciContatti(form, input.contact);
  const fields = validateAgainst(form, answers, contact, prefilled);
  if (Object.keys(fields).length) return { ok: false, status: 422, error: "Controlla i campi", fields };

  // Attribuzione: la visita registrata all'ingresso vince sui parametri correnti.
  const visit = input.visitId ? await db.visit.findUnique({ where: { id: input.visitId } }) : null;
  const t = input.tracking ?? {};
  const attr = {
    gclid: visit?.gclid ?? str(t.gclid),
    gbraid: visit?.gbraid ?? str(t.gbraid),
    wbraid: visit?.wbraid ?? str(t.wbraid),
    utmSource: visit?.utmSource ?? str(t.utmSource),
    utmMedium: visit?.utmMedium ?? str(t.utmMedium),
    utmCampaign: visit?.utmCampaign ?? str(t.utmCampaign),
    utmTerm: visit?.utmTerm ?? str(t.utmTerm),
    utmContent: visit?.utmContent ?? str(t.utmContent),
    matchType: visit?.matchType ?? str(t.matchType),
    device: visit?.device ?? str(t.device),
    network: visit?.network ?? str(t.network),
  };

  const [service, city, agency] = await Promise.all([
    str(answers.servizio) ? db.service.findUnique({ where: { slug: String(answers.servizio) } }) : null,
    str(answers.citta) ? db.city.findUnique({ where: { slug: String(answers.citta) } }) : null,
    str(answers.professionista) ? db.agency.findUnique({ where: { slug: String(answers.professionista) } }) : null,
  ]);

  const ignoti: Record<string, string> = {};
  if (answers.servizio && !service) ignoti.servizio = "Scegli un servizio dall'elenco";
  if (answers.citta && !city) ignoti.citta = "Scegli una città dall'elenco";
  if (Object.keys(ignoti).length) return { ok: false, status: 422, error: "Controlla i campi", fields: ignoti };

  // Il testo della casella viene fotografato adesso, insieme alla risposta:
  // se un domani lo riscriviamo, i lead vecchi devono conservare la frase che
  // quella persona ha davvero letto. È la parte che il GDPR chiede di poter
  // dimostrare, e la configurazione del modulo cambia.
  const passoContatti = form.steps.find((x) => x.config.type === "contact");
  const testoConsenso =
    passoContatti?.config.type === "contact" ? passoContatti.config.consentText : undefined;
  const contatto = {
    ...contact,
    ...(contact.consenso === "1" && testoConsenso ? { consenso_testo: testoConsenso } : {}),
  };

  const phonePrefix = str(contact.telefono_prefisso) ?? "";
  const phone = str(contact.telefono);
  const clientId = str(input.clientId) ?? form.config.clientId;
  const ipHash = hashIp(input.ip);

  const email = str(contact.email)?.toLowerCase();
  // Chi scrive (o si fa scrivere dal browser) il numero già col prefisso non lo vuole due volte.
  const telefono = phone ? (/^(\+|00)/.test(phone) ? phone : `${phonePrefix} ${phone}`.trim()) : undefined;
  // Il lavoro scelto ("Sturare WC") apre la descrizione: è la prima cosa
  // che il professionista legge, nell'email e nella pagina della richiesta.
  const description = str([str(answers.lavoro, 120) && `Lavoro: ${str(answers.lavoro, 120)}`, str(answers.descrizione, 4000)].filter(Boolean).join("\n"), 4200);

  const doppia = await giaInviata(input.sessionId, form.id, { email, phone: telefono, serviceId: service?.id, cityId: city?.id, description });
  if (doppia) return { ok: true, leadId: doppia, redirect: indirizzoFinale(form.config.redirectUrl, doppia) };
  // Per indirizzo email: nessuno deve poter riempire la casella di un altro di conferme.
  if (!consenti("richiestaGiorno", input.ip) || !consenti("richiestaEmail", email)) return troppe;

  const { lead } = await db.$transaction(async (tx) => {
    const submission = await tx.submission.create({
      data: {
        formId: form.id,
        answers: answers as Prisma.InputJsonValue,
        contact: contatto as Prisma.InputJsonValue,
        testMode: form.testMode,
        visitId: visit?.id,
        clientId,
        landingPath: str(percorsoPubblico(input.landingPath)),
        ipHash,
        userAgent: str(input.userAgent, 300),
      },
    });
    const lead = await tx.lead.create({
      data: {
        submissionId: submission.id,
        formId: form.id,
        serviceId: service?.id,
        cityId: city?.id,
        agencyId: agency?.id,
        budget: str(answers.budget),
        timing: str(answers.tempi),
        description,
        name: str(contact.nome),
        email,
        phone: telefono,
        company: str(contact.azienda),
        ...attr,
        landingPath: str(percorsoPubblico(input.landingPath)),
        clientId,
        value: form.config.value,
        currency: form.config.currency,
        eventType: form.config.eventType,
        status: form.testMode ? "rejected" : "new",
      },
    });
    await tx.analyticsEvent.create({
      data: {
        type: "form_submit",
        formId: form.id,
        sessionId: input.sessionId,
        path: str(percorsoPubblico(input.landingPath)),
        serviceSlug: service?.slug,
        citySlug: city?.slug,
        meta: { leadId: lead.id, testMode: form.testMode } as Prisma.InputJsonValue,
      },
    });
    if (input.sessionId) await tx.formDraft.updateMany({ where: { formId: form.id, sessionId: input.sessionId }, data: { converted: true, contact: Prisma.DbNull } });
    // Coda per l'upload offline (solo conversioni con upload API attivo).
    if (attr.gclid && !form.testMode) await enqueueUploads(tx, lead.id, form.id, attr.gclid, form.config.value);
    return { lead };
  });

  // Webhook: stesso payload del plugin (risposte + attribuzione + form_id),
  // più lead_id. Errori registrati, mai bloccanti.
  if (form.config.webhookUrl && !form.testMode) {
    const body = JSON.stringify({ ...answers, ...contact, ...attr, form_id: form.slug, lead_id: lead.id, client_id: clientId });
    try {
      const res = await fetch(form.config.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) console.error(`webhook ${form.config.webhookUrl}: HTTP ${res.status}`);
    } catch (e) {
      console.error("webhook error", e);
    }
  }

  // Notifiche: dopo la risposta al browser non serve aspettare, ma in ambienti
  // serverless il processo può morire: si attende con timeout breve.
  await Promise.race([
    Promise.all([dispatchNotifications(lead.id).catch((e) => console.error("notifiche", e)), sendBuyerConfirmation(lead.id).catch((e) => console.error("conferma", e)), processUploads({ leadId: lead.id }).catch((e) => console.error("upload", e))]),
    new Promise((r) => setTimeout(r, 8_000)),
  ]);

  return { ok: true, leadId: lead.id, redirect: indirizzoFinale(form.config.redirectUrl, lead.id) };
}

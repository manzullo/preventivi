// Smistamento: proposta di professionisti per un lead (stesso servizio, stesso
// perimetro città, ordinati per score), assegnazione (max 3 attive), invio
// via email al professionista, esito con prezzo di vendita.

import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { BASE_URL } from "@/lib/site";
import { cityScopeIds, agencyCardSelect, type AgencyCardData } from "@/modules/directory/listing";
import { sendBuyerAccepted } from "@/modules/notify/buyer";
import { sendEmail } from "@/modules/notify/email";
import { budgetLeggibile, oscuraContatti, tempiLeggibili } from "./etichette";

export const MAX_ACTIVE = 3;
export const TOKEN_DAYS = 14;
const ATTIVI = ["proposed", "sent", "accepted"];
const PIENO = `Già ${MAX_ACTIVE} professionisti attivi su questa richiesta`;

type Esito = { ok: boolean; message: string };
type Tx = Prisma.TransactionClient;

/** Mette in fila le operazioni sulla stessa richiesta: senza, due clic insieme supererebbero i tre posti. */
async function bloccaLead(tx: Tx, leadId: string) {
  await tx.$queryRaw`SELECT id FROM "Lead" WHERE id = ${leadId} FOR UPDATE`;
}

/**
 * I professionisti adatti. Per primo quello che il cliente ha chiesto per nome,
 * poi quelli della zona. `soloZona` esclude chi sta altrove: un idraulico di
 * Milano non serve per una perdita a Roma, quindi l'invio automatico lo usa
 * sempre; l'elenco nel pannello invece li mostra, con la loro città.
 */
export async function suggestAgencies(leadId: string, take = 5, { soloZona = false } = {}): Promise<AgencyCardData[]> {
  const lead = await db.lead.findUnique({ where: { id: leadId }, include: { city: true, service: true, assignments: { select: { agencyId: true } } } });
  if (!lead || take <= 0) return [];
  const exclude = lead.assignments.map((a) => a.agencyId);
  const scelto = lead.agencyId && !exclude.includes(lead.agencyId) ? await db.agency.findFirst({ where: { id: lead.agencyId, published: true }, select: agencyCardSelect }) : null;
  const primi = scelto ? [scelto] : [];
  // Senza servizio o senza città non si sa chi è adatto: da soli non si sceglie.
  if (primi.length >= take || (soloZona && (!lead.serviceId || !lead.city))) return primi;

  const cityIds = lead.city ? await cityScopeIds(lead.city) : undefined;
  const cerca = (extra: Prisma.AgencyWhereInput, quanti: number, presi: AgencyCardData[]) =>
    db.agency.findMany({
      where: { published: true, id: { notIn: [...exclude, ...presi.map((a) => a.id)] }, ...(lead.serviceId ? { services: { some: { serviceId: lead.serviceId } } } : {}), ...extra },
      select: agencyCardSelect,
      orderBy: [{ score: "desc" }, { reviewCount: "desc" }],
      take: quanti,
    });
  const zona = [...primi, ...(await cerca(cityIds ? { cityId: { in: cityIds } } : {}, take - primi.length, primi))];
  if (zona.length >= take || !cityIds || soloZona) return zona;
  return [...zona, ...(await cerca({}, take - zona.length, zona))];
}

export async function proposeAssignment(leadId: string, agencyId: string): Promise<Esito> {
  return db.$transaction(async (tx) => {
    await bloccaLead(tx, leadId);
    const agency = await tx.agency.findUnique({ where: { id: agencyId }, select: { published: true } });
    if (!agency?.published) return { ok: false, message: "La scheda del professionista non è pubblicata" };
    const active = await tx.leadAssignment.count({ where: { leadId, status: { in: ATTIVI } } });
    if (active >= MAX_ACTIVE) return { ok: false, message: PIENO };
    const exists = await tx.leadAssignment.findUnique({ where: { leadId_agencyId: { leadId, agencyId } } });
    if (exists) return { ok: false, message: "Professionista già proposto" };
    await tx.leadAssignment.create({ data: { leadId, agencyId, token: randomBytes(24).toString("base64url"), tokenExpiresAt: new Date(Date.now() + TOKEN_DAYS * 864e5) } });
    await tx.lead.updateMany({ where: { id: leadId, status: "new" }, data: { status: "qualified" } });
    return { ok: true, message: "Professionista proposto" };
  });
}

function leadEmailText(l: { id: string; company: string | null; budget: string | null; timing: string | null; description: string | null; service: { plural: string } | null; city: { name: string } | null }, agencyName: string, link: string): string {
  const note = oscuraContatti(l.description);
  return [
    `Buongiorno ${agencyName},`,
    "",
    `una richiesta su Mister Wolf corrisponde ai vostri servizi:`,
    `- Richiesta: ${l.service?.plural ?? "servizio n.d."} a ${l.city?.name ?? "città n.d."}`,
    `- Budget: ${budgetLeggibile(l.budget) ?? "-"} · Tempi: ${tempiLeggibili(l.timing) ?? "-"}`,
    l.company ? `- Azienda: ${l.company}` : null,
    note ? `- Note del cliente: ${note.slice(0, 600)}` : null,
    "",
    `Vi interessa? Rispondete da qui (senza login, link valido ${TOKEN_DAYS} giorni):`,
    link,
    "",
    `Dopo l'accettazione vedete nome, email e telefono del cliente e lo contattate direttamente. Nessuna commissione sul lavoro.`,
    `Riferimento: ${l.id.slice(-8)} · ${BASE_URL}`,
  ]
    .filter((x) => x !== null)
    .join("\n");
}

export function assignmentLink(token: string): string {
  return `${BASE_URL}/lead/${token}/`;
}

export async function sendAssignment(assignmentId: string): Promise<Esito> {
  const a = await db.leadAssignment.findUnique({ where: { id: assignmentId }, include: { agency: true, lead: { include: { service: true, city: true } } } });
  if (!a) return { ok: false, message: "Assegnazione non trovata" };
  // Chi ha già risposto non torna "inviato": perderebbe la risposta.
  if (a.status !== "proposed" && a.status !== "sent") return { ok: false, message: "Il professionista ha già risposto" };
  if (a.lead.status === "rejected") return { ok: false, message: "La richiesta è scartata: rimettila in lavorazione prima di inviarla" };

  let token = a.token;
  if (!token || !a.tokenExpiresAt || a.tokenExpiresAt < new Date()) {
    token = randomBytes(24).toString("base64url");
    await db.leadAssignment.update({ where: { id: a.id }, data: { token, tokenExpiresAt: new Date(Date.now() + TOKEN_DAYS * 864e5) } });
  }
  // Se nel frattempo ha già risposto, la risposta resta quella.
  const segna = (data: Prisma.LeadAssignmentUpdateManyMutationInput) => db.leadAssignment.updateMany({ where: { id: a.id, status: { in: ["proposed", "sent"] } }, data });

  if (!a.agency.email) {
    await segna({ status: "sent", sentAt: new Date(), note: "Avvisato a mano (il professionista non ha email in scheda)" });
    return { ok: true, message: "Segnato come avvisato a mano: il professionista non ha email" };
  }
  try {
    await sendEmail([a.agency.email], `Nuova richiesta: ${a.lead.service?.plural ?? "servizio"} a ${a.lead.city?.name ?? ""}`, leadEmailText(a.lead, a.agency.name, assignmentLink(token)));
  } catch (e) {
    const message = `Invio fallito: ${String(e).slice(0, 200)}`;
    await segna({ note: message });
    return { ok: false, message };
  }
  await segna({ status: "sent", sentAt: new Date(), note: null });
  return { ok: true, message: `Inviato a ${a.agency.email}` };
}

type Cambio = { cambiato: boolean; message?: string };

/** Il passaggio di stato, uno alla volta per richiesta, con le conseguenze sul lead. */
async function cambiaStato(id: string, status: string, opts: { price?: number | null; soloAperte?: boolean } = {}): Promise<Cambio> {
  return db.$transaction(async (tx) => {
    const trovata = await tx.leadAssignment.findUnique({ where: { id }, select: { leadId: true } });
    if (!trovata) return { cambiato: false, message: "Assegnazione non trovata" };
    await bloccaLead(tx, trovata.leadId);
    // Si rilegge dopo il blocco: prima poteva essere già cambiata.
    const a = await tx.leadAssignment.findUniqueOrThrow({ where: { id }, include: { lead: { select: { status: true, soldPrice: true } } } });
    const aperta = a.status === "proposed" || a.status === "sent";
    if (opts.soloAperte && !aperta) return { cambiato: false, message: a.status === "accepted" ? "Già accettata" : "Già rifiutata" };
    if (opts.soloAperte && a.lead.status === "rejected") return { cambiato: false, message: "La richiesta è stata chiusa" };
    if (a.status === "declined" && status !== "declined") {
      const attivi = await tx.leadAssignment.count({ where: { leadId: a.leadId, status: { in: ATTIVI } } });
      if (attivi >= MAX_ACTIVE) return { cambiato: false, message: PIENO };
    }
    const risposta = status === "accepted" || status === "declined";
    await tx.leadAssignment.update({ where: { id }, data: { status, price: opts.price ?? undefined, ...(risposta && a.status !== status ? { respondedAt: new Date() } : {}) } });

    if (status === "accepted" && a.lead.status !== "sold") {
      await tx.lead.update({ where: { id: a.leadId }, data: { status: "sold", soldAt: new Date(), soldPrice: opts.price ?? a.lead.soldPrice ?? undefined } });
    }
    // Tolta l'unica accettazione, la richiesta torna da smistare.
    if (a.status === "accepted" && status !== "accepted" && a.lead.status === "sold") {
      const altre = await tx.leadAssignment.count({ where: { leadId: a.leadId, status: "accepted" } });
      if (altre === 0) await tx.lead.update({ where: { id: a.leadId }, data: { status: "qualified", soldAt: null, soldPrice: null } });
    }
    return { cambiato: a.status !== status };
  });
}

/** Esito segnato a mano dal pannello, per chi ha risposto al telefono. */
export async function setAssignmentStatus(assignmentId: string, status: string, price?: number | null): Promise<Esito> {
  if (!["proposed", "sent", "accepted", "declined"].includes(status)) return { ok: false, message: "Stato non valido" };
  const prezzo = typeof price === "number" && Number.isFinite(price) && price >= 0 ? Math.round(price) : null;
  const r = await cambiaStato(assignmentId, status, { price: prezzo });
  if (r.message) return { ok: false, message: r.message };
  if (r.cambiato && status === "accepted") await sendBuyerAccepted(assignmentId);
  return { ok: true, message: "Stato aggiornato" };
}

/**
 * Smistamento in un click: propone i primi professionisti della zona fino a
 * riempire i posti attivi (max 3) e manda subito l'email a chi ce l'ha. Chi non
 * ha email resta "proposto": segnarlo inviato direbbe al cliente una cosa falsa.
 */
export async function autoAssign(leadId: string): Promise<Esito> {
  const active = await db.leadAssignment.count({ where: { leadId, status: { in: ATTIVI } } });
  const free = MAX_ACTIVE - active;
  if (free <= 0) return { ok: false, message: PIENO };
  const picks = await suggestAgencies(leadId, free, { soloZona: true });
  if (picks.length === 0) return { ok: false, message: "Nessun professionista pubblicato in zona per questo servizio" };
  const results: string[] = [];
  let riusciti = 0;
  for (const p of picks) {
    const proposta = await proposeAssignment(leadId, p.id);
    if (!proposta.ok) { results.push(`${p.name}: ${proposta.message}`); continue; }
    const row = await db.leadAssignment.findUniqueOrThrow({ where: { leadId_agencyId: { leadId, agencyId: p.id } }, select: { id: true, agency: { select: { email: true, phone: true } } } });
    if (!row.agency.email) {
      await db.leadAssignment.update({ where: { id: row.id }, data: { note: "Senza email: da avvisare a mano" } });
      results.push(`${p.name}: senza email, da avvisare a mano${row.agency.phone ? ` (${row.agency.phone})` : ""}`);
      riusciti++;
      continue;
    }
    const s = await sendAssignment(row.id);
    if (s.ok) riusciti++;
    results.push(`${p.name}: ${s.message}`);
  }
  return { ok: riusciti > 0, message: results.join(" · ") };
}

async function rispondi(id: string, answer: "accepted" | "declined"): Promise<Esito> {
  const r = await cambiaStato(id, answer, { soloAperte: true });
  if (!r.cambiato) return { ok: false, message: r.message ?? "Già chiusa" };
  if (answer === "accepted") await sendBuyerAccepted(id);
  return { ok: true, message: answer === "accepted" ? "Richiesta accettata" : "Richiesta rifiutata" };
}

/**
 * Risposta del professionista dal link nell'email. Accettata → contatto visibile e
 * lead segnato venduto (il prezzo lo mette l'admin); rifiutata → posto libero.
 */
export async function respondToAssignment(token: string, answer: "accepted" | "declined"): Promise<Esito> {
  const a = token ? await db.leadAssignment.findUnique({ where: { token }, select: { id: true, tokenExpiresAt: true } }) : null;
  if (!a) return { ok: false, message: "Link non valido" };
  if (a.tokenExpiresAt && a.tokenExpiresAt < new Date()) return { ok: false, message: "Link scaduto: chiedeteci un nuovo invio" };
  return rispondi(a.id, answer);
}

/** La stessa risposta, data dall'area riservata: vale solo per le proprie richieste già inviate. */
export async function respondAsOwner(agencyId: string, assignmentId: string, answer: "accepted" | "declined"): Promise<Esito> {
  const a = await db.leadAssignment.findUnique({ where: { id: assignmentId }, select: { id: true, agencyId: true, status: true } });
  if (!a || a.agencyId !== agencyId || a.status === "proposed") return { ok: false, message: "Richiesta non trovata" };
  return rispondi(a.id, answer);
}

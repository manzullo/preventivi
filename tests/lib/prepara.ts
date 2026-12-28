// Preparazione comune: i test scrivono e cancellano, quindi girano solo su un
// database che ha "test" nel nome. Vedi tests/README.md.
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL ?? "";
if (!/\/[^/?]*test[^/?]*(\?|$)/.test(url)) throw new Error('TEST_DATABASE_URL deve indicare un database con "test" nel nome');
process.env.DATABASE_URL = url;
process.env.APP_SECRET = "segreto-dei-test";
process.env.NEXT_PUBLIC_SITE_URL = "https://sito.test";

export const caso = () => randomUUID().slice(0, 8);

export async function svuota() {
  const { db } = await import("@/lib/db");
  await db.$executeRawUnsafe(`TRUNCATE "Lead","Submission","LeadAssignment","FormDraft","Form","FormStep","Agency","AgencyClaim","OwnerLogin","Service","City","AnalyticsEvent","Visit","Setting","Notification","NotificationLog","AdminUser" CASCADE`);
  return db;
}

/** Due città e due servizi con professionisti finti; il primo di Roma non ha email. */
export async function semina() {
  const db = await svuota();
  const roma = await db.city.create({ data: { slug: "roma", name: "Roma", province: "RM", isCapital: true, lat: 41.9, lng: 12.5 } });
  const milano = await db.city.create({ data: { slug: "milano", name: "Milano", province: "MI", isCapital: true, lat: 45.4, lng: 9.2 } });
  const fiumicino = await db.city.create({ data: { slug: "fiumicino", name: "Fiumicino", province: "RM", isCapital: false, capitalSlug: "roma", lat: 41.7, lng: 12.2 } });
  const idraulici = await db.service.create({ data: { slug: "idraulici", name: "Idraulici", plural: "Idraulici", position: 1, queries: [] } });
  const notai = await db.service.create({ data: { slug: "notai", name: "Notai", plural: "Notai", position: 2, queries: [] } });
  const pro = (slug: string, cityId: string, serviceId: string, score: number, email: string | null, published = true) =>
    db.agency.create({ data: { slug, name: `Ditta ${slug}`, cityId, score, email, phone: "06 0000000", source: "test", published, services: { create: { serviceId } } } });
  const r = {
    r1: await pro("r1", roma.id, idraulici.id, 90, null),
    r2: await pro("r2", roma.id, idraulici.id, 80, "r2@ditta.test"),
    r3: await pro("r3", fiumicino.id, idraulici.id, 70, "r3@ditta.test"),
    r4: await pro("r4", roma.id, idraulici.id, 60, "r4@ditta.test"),
    bozza: await pro("bozza", roma.id, idraulici.id, 99, "bozza@ditta.test", false),
    m1: await pro("m1", milano.id, idraulici.id, 95, "m1@ditta.test"),
    notaio: await pro("notaio", roma.id, notai.id, 97, "notaio@ditta.test"),
  };
  const { ensureDefaultForm } = await import("@/modules/leadforms/forms");
  await ensureDefaultForm();
  return { db, roma, milano, fiumicino, idraulici, notai, pro: r };
}

export const richiesta = (extra: Record<string, unknown> = {}, contatti: Record<string, unknown> = {}) => ({
  formSlug: "preventivo",
  answers: { servizio: "idraulici", lavoro: "Altro lavoro", citta: "roma", budget: "lt200", tempi: "urgent", descrizione: "Perde il lavello", ...extra },
  contact: { nome: "Giulia Prova", email: `${caso()}@cliente.test`, telefono: "333 1234567", telefono_prefisso: "+39", consenso: "1", ...contatti },
  sessionId: randomUUID(),
});

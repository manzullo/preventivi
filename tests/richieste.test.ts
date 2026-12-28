// Il giro completo di una richiesta: invio, scelta dei professionisti, avvisi,
// risposta, contatti. Gira su un database di prova con una posta finta.
import { caso, richiesta, semina } from "./lib/prepara";
import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import { accendiPosta } from "./lib/posta";
import { firmaValida, valoreGrazie } from "@/lib/crypto";
import { BASE_URL } from "@/lib/site";
import { getPublicForm } from "@/modules/leadforms/forms";
import { submitForm } from "@/modules/leadforms/submit";
import { autoAssign, proposeAssignment, respondAsOwner, respondToAssignment, sendAssignment, setAssignmentStatus, suggestAgencies } from "@/modules/leads/assign";
import { POST as bozzaPost, GET as bozzaGet } from "@/app/api/forms/draft/route";
import { POST as inviaPost } from "@/app/api/forms/submit/route";

let s: Awaited<ReturnType<typeof semina>>;
let posta: Awaited<ReturnType<typeof accendiPosta>>;
beforeEach(async () => {
  s = await semina();
  await posta?.spegni();
  posta = await accendiPosta();
});
after(async () => {
  await posta.spegni();
  await s.db.$disconnect();
});

async function invia(extra = {}, contatti = {}) {
  const r = await submitForm(richiesta(extra, contatti));
  assert.ok(r.ok, JSON.stringify(r));
  return s.db.lead.findUniqueOrThrow({ where: { id: r.leadId } });
}
const assegnazioni = (leadId: string) => s.db.leadAssignment.findMany({ where: { leadId }, include: { agency: true }, orderBy: { createdAt: "asc" } });

describe("invio della richiesta", () => {
  test("salva i dati e manda la conferma con il link firmato", async () => {
    const l = await invia();
    assert.equal(l.phone, "+39 333 1234567");
    assert.equal(l.serviceId, s.idraulici.id);
    assert.match(l.description!, /^Lavoro: Altro lavoro\nPerde il lavello$/);
    const [conferma] = posta.per(l.email!);
    const k = new RegExp(`/richiesta/${l.id}/\\?k=([\\w-]+)`).exec(conferma.testo)?.[1];
    assert.ok(firmaValida(l.id, k));
  });

  test("il ritorno a /grazie/ è firmato, e quella firma non apre la pagina della richiesta", async () => {
    const r = await submitForm(richiesta());
    assert.ok(r.ok);
    const k = new URL(r.redirect, BASE_URL).searchParams.get("k")!;
    assert.ok(firmaValida(valoreGrazie(r.leadId), k));
    assert.ok(!firmaValida(r.leadId, k));
  });

  test("a un sito esterno la firma non arriva", async () => {
    const f = await s.db.form.findFirstOrThrow();
    await s.db.form.update({ where: { id: f.id }, data: { config: { ...(f.config as object), redirectUrl: "https://altrove.test/fatto" } } });
    const r = await submitForm(richiesta());
    assert.ok(r.ok);
    assert.equal(r.redirect, `https://altrove.test/fatto?lead=${r.leadId}`);
  });

  test("senza consenso, con campi mancanti o valori inventati non passa", async () => {
    const campi = async (extra: object, contatti: object = {}) => {
      const r = await submitForm(richiesta(extra as Record<string, unknown>, contatti as Record<string, unknown>));
      assert.ok(!r.ok);
      return Object.keys(r.fields ?? {});
    };
    assert.deepEqual(await campi({}, { consenso: "" }), ["consenso"]);
    assert.deepEqual(await campi({}, { email: "a@b.it,altro@c.it" }), ["email"]);
    assert.deepEqual(await campi({}, { telefono: { a: 1 } }), ["telefono"]);
    assert.deepEqual(await campi({ budget: "un milione" }), ["budget"]);
    assert.deepEqual(await campi({ servizio: "inventato" }), ["servizio"]);
    assert.deepEqual(await campi({ citta: undefined }), ["citta"]);
    assert.equal(await s.db.lead.count(), 0);
  });

  test("i contatti non si saltano fingendoli precompilati", async () => {
    const f = await s.db.formStep.findFirstOrThrow({ where: { key: "contatti" } });
    await s.db.formStep.update({ where: { id: f.id }, data: { config: { ...(f.config as object), skipIfPrefilled: true } } });
    const r = await submitForm({ ...richiesta(), contact: {}, prefilled: { contatti: "1" } });
    assert.ok(!r.ok);
  });

  test("accetta un comune piccolo e un numero già con il prefisso", async () => {
    const l = await invia({ citta: "fiumicino" }, { telefono: "+39 333 1234567" });
    assert.equal(l.cityId, s.fiumicino.id);
    assert.equal(l.phone, "+39 333 1234567");
  });

  test("lo stesso invio ripetuto non crea un'altra richiesta, ma solo nella stessa sessione", async () => {
    const dati = richiesta();
    const [a, b] = [await submitForm(dati), await submitForm(dati)];
    assert.ok(a.ok && b.ok);
    assert.equal(a.leadId, b.leadId);
    const c = await submitForm({ ...dati, sessionId: richiesta().sessionId });
    assert.ok(c.ok);
    assert.notEqual(c.leadId, a.leadId);
  });

  test("troppe richieste per la stessa email si fermano", async () => {
    const email = `${caso()}@cliente.test`;
    const esiti = [];
    for (let i = 0; i < 8; i++) esiti.push((await submitForm(richiesta({ descrizione: `n. ${i}` }, { email }))).ok);
    assert.deepEqual(esiti, [true, true, true, true, true, true, false, false]);
  });

  test("troppi invii dallo stesso IP rispondono 429, e l'IP inventato non aiuta", async () => {
    const stati = [];
    for (let i = 0; i < 17; i++) {
      const res = await inviaPost(new Request("https://sito.test/api/forms/submit/", { method: "POST", headers: { "x-forwarded-for": `10.0.0.${i}, 203.0.113.9` }, body: JSON.stringify({ ...richiesta(), contact: {} }) }));
      stati.push(res.status);
    }
    assert.deepEqual(stati.slice(-3), [422, 429, 429]);
  });

  test("corpi rotti rispondono 400, non 500", async () => {
    for (const body of ["", "null", "[]", "{", JSON.stringify({ formSlug: "preventivo", answers: null, contact: null }), `"${"a".repeat(70_000)}"`]) {
      const res = await inviaPost(new Request("https://sito.test/", { method: "POST", body }));
      assert.equal(res.status, 400, body.slice(0, 30));
    }
  });

  test("un indirizzo web al posto del nome non finisce nel saluto", async () => {
    const l = await invia({}, { nome: "https://truffa.test clicca" });
    assert.ok(!posta.per(l.email!)[0].testo.includes("truffa"));
  });

  test("il modulo pubblico non rivela l'indirizzo del webhook", async () => {
    const f = await s.db.form.findFirstOrThrow();
    await s.db.form.update({ where: { id: f.id }, data: { config: { ...(f.config as object), webhookUrl: "https://hook.test/segreto" } } });
    assert.ok(!JSON.stringify(await getPublicForm("preventivo")).includes("segreto"));
    assert.equal((await getPublicForm("preventivo", { interno: true }))?.config.webhookUrl, "https://hook.test/segreto");
  });
});

describe("bozze", () => {
  const sessionId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
  const salva = (contact: object) => bozzaPost(new Request("https://sito.test/", { method: "POST", body: JSON.stringify({ formSlug: "preventivo", sessionId, answers: { servizio: "idraulici", altro: "x" }, contact }) }));
  const contatti = { nome: "Giulia", email: "g@cliente.test" };

  test("i contatti si salvano solo con il consenso e spariscono se viene tolto", async () => {
    await salva(contatti);
    const b = await s.db.formDraft.findFirstOrThrow();
    assert.equal(b.contact, null);
    assert.deepEqual(b.answers, { servizio: "idraulici" });
    await salva({ ...contatti, consenso: "1" });
    assert.equal(((await s.db.formDraft.findFirstOrThrow()).contact as { nome: string }).nome, "Giulia");
    await salva({ ...contatti, consenso: "" });
    assert.equal((await s.db.formDraft.findFirstOrThrow()).contact, null);
  });

  test("dopo l'invio la bozza non restituisce né riprende i contatti", async () => {
    await salva({ ...contatti, consenso: "1" });
    assert.ok((await submitForm({ ...richiesta(), sessionId })).ok);
    await salva({ ...contatti, consenso: "1" });
    assert.equal((await s.db.formDraft.findFirstOrThrow()).contact, null);
    const res = await bozzaGet(new Request(`https://sito.test/?form=preventivo&session=${sessionId}`));
    assert.equal((await res.json()).draft, null);
  });

  test("un codice di sessione corto non apre niente", async () => {
    assert.equal((await bozzaGet(new Request("https://sito.test/?form=preventivo&session=1"))).status, 400);
  });
});

describe("scelta dei professionisti", () => {
  test("al massimo 3, della zona, del servizio giusto e pubblicati", async () => {
    const l = await invia();
    assert.ok((await autoAssign(l.id)).ok);
    assert.deepEqual((await assegnazioni(l.id)).map((a) => a.agency.slug), ["r1", "r2", "r3"]);
    assert.equal((await autoAssign(l.id)).ok, false);
    assert.equal((await proposeAssignment(l.id, s.pro.r4.id)).ok, false);
  });

  test("non si manda da sola una richiesta fuori zona o senza servizio", async () => {
    const l = await invia({ citta: "milano" });
    await autoAssign(l.id);
    assert.deepEqual((await assegnazioni(l.id)).map((a) => a.agency.slug), ["m1"]);
    const altra = await invia({ descrizione: "altro" });
    await s.db.lead.update({ where: { id: altra.id }, data: { serviceId: null } });
    assert.equal((await autoAssign(altra.id)).ok, false);
  });

  test("il professionista scelto dal cliente viene per primo", async () => {
    const l = await invia({ professionista: "r4" });
    assert.deepEqual((await suggestAgencies(l.id, 3)).map((a) => a.slug), ["r4", "r1", "r2"]);
  });

  test("chi non ha email resta da avvisare, non risulta inviato", async () => {
    const l = await invia();
    await autoAssign(l.id);
    const [senza, con] = await assegnazioni(l.id);
    assert.equal(senza.status, "proposed");
    assert.equal(con.status, "sent");
    await sendAssignment(senza.id);
    assert.equal((await assegnazioni(l.id))[0].status, "sent");
  });

  test("proposte contemporanee non superano i tre posti", async () => {
    const l = await invia();
    await Promise.all([s.pro.r1, s.pro.r2, s.pro.r3, s.pro.r4, s.pro.m1].map((a) => proposeAssignment(l.id, a.id)));
    assert.equal((await assegnazioni(l.id)).length, 3);
  });

  test("l'email al professionista è leggibile e non contiene i contatti", async () => {
    const l = await invia({ descrizione: "Chiamatemi al 347 765 4321 o a giulia@casa.it, budget 1.500 €" });
    await autoAssign(l.id);
    const { testo } = posta.per("r2@ditta.test")[0];
    assert.match(testo, /Budget: meno di 200 € · Tempi: urgente/);
    assert.match(testo, /budget 1\.500 €/);
    for (const x of ["347 765 4321", "giulia@casa.it", l.name!, l.email!, "1234567"]) assert.ok(!testo.includes(x), x);
  });
});

describe("risposta del professionista", () => {
  let leadId: string;
  let email: string;
  let a: Awaited<ReturnType<typeof assegnazioni>>;
  beforeEach(async () => {
    const l = await invia();
    leadId = l.id;
    email = l.email!;
    await autoAssign(l.id);
    a = await assegnazioni(l.id);
  });
  const stato = async () => (await s.db.lead.findUniqueOrThrow({ where: { id: leadId } })).status;

  test("accetta: il cliente viene avvisato una volta sola, anche con due clic insieme", async () => {
    const esiti = await Promise.all([respondToAssignment(a[1].token!, "accepted"), respondToAssignment(a[1].token!, "accepted")]);
    assert.equal(esiti.filter((e) => e.ok).length, 1);
    assert.equal(await stato(), "sold");
    assert.equal(posta.per(email).filter((x) => x.testo.includes("ha accettato")).length, 1);
    assert.equal((await respondToAssignment(a[1].token!, "declined")).ok, false);
  });

  test("dall'area riservata vale lo stesso, ma solo sulle proprie richieste già inviate", async () => {
    assert.equal((await respondAsOwner(s.pro.r3.id, a[1].id, "accepted")).ok, false);
    assert.equal((await respondAsOwner(s.pro.r1.id, a[0].id, "accepted")).ok, false, "ancora da inviare");
    assert.equal((await respondAsOwner(s.pro.r2.id, a[1].id, "accepted")).ok, true);
    assert.equal(await stato(), "sold");
    assert.equal(posta.per(email).filter((x) => x.testo.includes("ha accettato")).length, 1);
  });

  test("rifiuta: il posto si libera per un altro", async () => {
    assert.ok((await respondToAssignment(a[1].token!, "declined")).ok);
    assert.ok((await proposeAssignment(leadId, s.pro.r4.id)).ok);
    assert.equal((await setAssignmentStatus(a[1].id, "accepted")).ok, false, "i tre posti sono di nuovo pieni");
  });

  test("link scaduto, inventato o richiesta chiusa: niente contatti", async () => {
    await s.db.leadAssignment.update({ where: { id: a[1].id }, data: { tokenExpiresAt: new Date(0) } });
    assert.equal((await respondToAssignment(a[1].token!, "accepted")).ok, false);
    assert.equal((await respondToAssignment("inventato", "accepted")).ok, false);
    await s.db.lead.update({ where: { id: leadId }, data: { status: "rejected" } });
    assert.equal((await respondToAssignment(a[2].token!, "accepted")).ok, false);
  });

  test("un nuovo invio non cancella una risposta già data", async () => {
    await respondToAssignment(a[1].token!, "accepted");
    assert.equal((await sendAssignment(a[1].id)).ok, false);
    assert.equal((await assegnazioni(leadId))[1].status, "accepted");
  });

  test("tolta l'unica accettazione la richiesta torna da smistare", async () => {
    await setAssignmentStatus(a[1].id, "accepted", 20);
    assert.equal(await stato(), "sold");
    await setAssignmentStatus(a[1].id, "declined");
    assert.equal(await stato(), "qualified");
  });
});


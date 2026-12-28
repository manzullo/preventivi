// Il giro completo nel browser, su una copia locale con dati finti: il cliente
// compila col telefono, il pannello smista, il professionista accetta.
// Vedi tests/README.md.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { chromium, type Page } from "playwright-core";
import { db } from "../src/lib/db";
import { hashPassword } from "../src/lib/password";

const URL_SITO = (process.env.E2E_URL ?? "http://localhost:4450").replace(/\/$/, "");
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(URL_SITO)) throw new Error("Solo su un sito locale");
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("Solo su un database locale");

const cliente = { nome: "Giulia Collaudo", email: `giulia-${Date.now()}@cliente.test`, telefono: "333 7654321" };
const passo = (t: string) => console.log(`✓ ${t}`);
const foto = async (p: Page, nome: string) => { if (process.env.FOTO) await p.screenshot({ path: `${process.env.FOTO}/${nome}.png`, fullPage: true }); };

async function entra(p: Page, email: string, pw: string) {
  await p.goto(`${URL_SITO}/admin/login/`);
  await p.fill("[name=email]", email);
  await p.fill("[name=password]", pw);
  await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.includes("login"));
}

async function main() {
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const contesto = (largo = 1200) => browser.newContext({ viewport: { width: largo, height: 800 } }).then(async (c) => { const p = await c.newPage(); p.setDefaultTimeout(20_000); return p; });
  const titolare = { email: `titolare-${Date.now()}@ditta.test`, agencyId: "" };
  const utente = { email: `lettore-${Date.now()}@sito.test`, pw: randomBytes(12).toString("hex") };
  try {
    // --- Cliente, dal telefono
    const c = await contesto(390);
    await c.goto(`${URL_SITO}/preventivo/?servizio=idraulici&citta=roma`);
    for (const scelta of ["Altro lavoro", "Meno di 200 €", "È urgente"]) await c.getByRole("radio", { name: scelta }).click();
    await c.locator("textarea").fill("Perde il lavello, chiamatemi al 347 1112233");
    await c.getByRole("button", { name: /Continua/ }).click();
    await c.getByText("Ecco cosa chiederemo").waitFor();
    await c.getByRole("button", { name: /Continua/ }).click();
    await c.fill("[name=nome]", cliente.nome);
    await c.fill("[name=email]", cliente.email);
    await c.fill("[name=telefono]", cliente.telefono);
    await c.waitForTimeout(1500);
    assert.equal(await db.formDraft.count({ where: { contact: { path: ["email"], equals: cliente.email } } }), 0);
    passo("prima del consenso i contatti non vengono salvati");
    await c.getByRole("checkbox").check();
    await foto(c, "1-contatti");
    await c.getByRole("button", { name: /Ricevi i preventivi/ }).click();
    await c.waitForURL(/\/grazie\//);
    await c.getByText(/Richiesta ricevuta, Giulia/).waitFor();
    await foto(c, "2-grazie");
    const lead = await db.lead.findFirstOrThrow({ where: { email: cliente.email } });
    passo("il cliente invia e arriva alla conferma");

    const estraneo = await contesto();
    await estraneo.goto(`${URL_SITO}/grazie/?lead=${lead.id}`);
    assert.ok(!(await estraneo.content()).includes(cliente.email));
    assert.equal((await estraneo.goto(`${URL_SITO}/richiesta/${lead.id}/?k=sbagliata`))?.status(), 404);
    for (const x of [`lead/${lead.id}/`, "lead/", "lead/export/"]) {
      const r = await estraneo.request.get(`${URL_SITO}/admin/${x}`, { maxRedirects: 0 });
      assert.ok(!(await r.text()).includes(cliente.email), x);
    }
    passo("chi non ha la chiave non legge i dati, né dal sito né dal pannello");

    // --- Pannello
    const a = await contesto();
    await entra(a, process.env.ADMIN_EMAIL ?? "", process.env.ADMIN_PASSWORD ?? "");
    await a.goto(`${URL_SITO}/admin/lead/${lead.id}/`);
    await a.getByRole("button", { name: /Smista ai primi/ }).click();
    await a.waitForURL(/msg=/);
    const smistate = await db.leadAssignment.findMany({ where: { leadId: lead.id }, include: { agency: { include: { city: true } } } });
    assert.ok(smistate.length > 0 && smistate.length <= 3);
    assert.ok(smistate.every((x) => x.agency.city?.slug === "roma" || x.agency.city?.capitalSlug === "roma"));
    await foto(a, "3-smistamento");
    for (let n = await a.getByRole("button", { name: "Segna come avvisato" }).count(); n > 0; n--) {
      await a.getByRole("button", { name: "Segna come avvisato" }).first().click();
      await a.waitForFunction((resto) => [...document.querySelectorAll("button")].filter((b) => b.textContent === "Segna come avvisato").length === resto, n - 1);
    }
    passo(`il pannello sceglie ${smistate.length} professionisti di Roma`);

    // --- Professionista, dal link
    const [prima, seconda] = smistate;
    const p = await contesto(390);
    await p.goto(`${URL_SITO}/lead/${prima.token}/`);
    let testo = await p.content();
    for (const x of [cliente.email, "7654321", "347 1112233", "Collaudo"]) assert.ok(!testo.includes(x), `visibile prima: ${x}`);
    await p.getByRole("button", { name: /Accetto/ }).click();
    await p.getByText("Contatto del cliente").waitFor();
    testo = await p.content();
    for (const x of [cliente.email, "7654321", "347 1112233"]) assert.ok(testo.includes(x), `manca dopo: ${x}`);
    await foto(p, "4-accettata");
    passo("i contatti compaiono solo dopo l'accettazione");

    // --- Professionista, dall'area riservata
    if (seconda) {
      titolare.agencyId = seconda.agencyId;
      const token = () => randomBytes(24).toString("hex");
      await db.agencyClaim.create({ data: { agencyId: seconda.agencyId, email: titolare.email, token: token(), status: "approved", approvedAt: new Date() } });
      const [buono, altrui] = [token(), token()];
      await db.ownerLogin.createMany({ data: [{ agencyId: seconda.agencyId, email: titolare.email, token: buono }, { agencyId: seconda.agencyId, email: "collega@ditta.test", token: altrui }] });
      const t = await contesto(390);
      await t.goto(`${URL_SITO}/area/entra/?token=${altrui}`);
      await t.getByText(/non ancora approvata/).waitFor();
      await t.goto(`${URL_SITO}/area/entra/?token=${buono}`);
      await t.goto(`${URL_SITO}/area/richieste/`);
      assert.ok(!(await t.content()).includes(cliente.email));
      await t.getByRole("button", { name: /Accetto/ }).first().click();
      await t.getByText(cliente.email).waitFor();
      await foto(t, "5-area");
      await db.agencyClaim.updateMany({ where: { email: titolare.email }, data: { status: "rejected" } });
      await t.goto(`${URL_SITO}/area/richieste/`);
      assert.ok(!(await t.content()).includes(cliente.email));
      passo("l'area riservata si apre solo al titolare approvato, e si chiude se viene respinto");
    }

    await c.getByRole("link", { name: /Segui la tua richiesta/ }).click();
    await c.getByText(/hanno accettato|ha accettato/).first().waitFor();
    await foto(c, "6-richiesta-cliente");
    passo("il cliente vede chi ha accettato");

    // --- Utente di sola lettura
    await db.adminUser.create({ data: { email: utente.email, role: "viewer", password: hashPassword(utente.pw) } });
    const v = await contesto();
    await entra(v, utente.email, utente.pw);
    await v.goto(`${URL_SITO}/admin/lead/${lead.id}/`);
    await v.locator("select[name=status]").selectOption("rejected");
    await v.getByRole("button", { name: "Salva stato" }).click();
    await v.waitForURL(/permessi/);
    assert.equal((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status, "sold");
    await db.adminUser.update({ where: { email: utente.email }, data: { active: false } });
    const spento = await v.request.get(`${URL_SITO}/admin/lead/`, { maxRedirects: 0 });
    assert.ok(!(await spento.text()).includes(cliente.email));
    passo("chi è di sola lettura non modifica, chi è spento non legge più");
  } finally {
    await browser.close();
    await db.adminUser.deleteMany({ where: { email: utente.email } });
    if (titolare.agencyId) {
      await db.agencyClaim.deleteMany({ where: { email: titolare.email } });
      await db.ownerLogin.deleteMany({ where: { agencyId: titolare.agencyId, email: { in: [titolare.email, "collega@ditta.test"] } } });
    }
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

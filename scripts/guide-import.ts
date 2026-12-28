// Porta le guide ai prezzi di data/guide/*.md nelle pagine del blog, sempre come
// bozze: si pubblicano una per una da /admin/pagine/, dopo averle lette.
// Una guida che esiste già non si tocca, perché può essere stata corretta in
// admin: per riscriverla dal file serve --aggiorna, e lo stato pubblicata o
// bozza resta comunque quello che era. Uso:
//   tsx scripts/guide-import.ts [--dry] [--aggiorna] [--solo slug]
import "./lib/env";
import fs from "node:fs";
import { db } from "../src/lib/db";
import { parseBlocks } from "../src/modules/content/blocks";
import { argomenti } from "./lib/siti";

const { flag, opt } = argomenti();
const DRY = flag("--dry");
const AGGIORNA = flag("--aggiorna");
const SOLO = opt("--solo");
const DIR = "data/guide";
const CAMPI = ["slug", "title", "description", "servizio", "lavoro", "verificata"] as const;

type Guida = Record<(typeof CAMPI)[number], string> & { body: string };

/** Intestazione fra due righe "---" (una riga "campo: valore" per campo), poi il testo. */
function leggi(file: string): Guida {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
  if (!m) throw new Error(`${file}: intestazione mancante`);
  const campi = Object.fromEntries(m[1].split("\n").map((r) => [r.slice(0, r.indexOf(":")).trim(), r.slice(r.indexOf(":") + 1).trim()]));
  for (const c of CAMPI) if (!campi[c]) throw new Error(`${file}: manca "${c}"`);
  return { ...(campi as Omit<Guida, "body">), body: m[2].trim() };
}

/** Gli errori che in pagina non si vedrebbero, o si vedrebbero male. */
function controlla(g: Guida, servizi: Set<string>): string[] {
  const out: string[] = [];
  if (g.title.length > 65) out.push(`titolo di ${g.title.length} caratteri (massimo 65)`);
  if (g.description.length > 155) out.push(`descrizione di ${g.description.length} caratteri (massimo 155)`);
  const codici = parseBlocks(g.body).flatMap((b) => (b.kind === "code" ? [b] : []));
  for (const c of codici) if (c.attrs.servizio && !servizi.has(c.attrs.servizio)) out.push(`categoria "${c.attrs.servizio}" inesistente`);
  const richiesta = codici.find((c) => c.name === "preventivi");
  if (richiesta?.attrs.servizio !== g.servizio || richiesta?.attrs.lavoro !== g.lavoro) out.push("[preventivi] manca o non corrisponde a servizio e lavoro dell'intestazione");
  // Il markdown del sito accetta solo indirizzi senza spazi né parentesi.
  for (const l of g.body.matchAll(/\]\(([^)]*)\)/g)) if (!/^(https?:\/\/[^\s(]+|\/[^\s(]*)$/.test(l[1])) out.push(`link non valido: ${l[1]}`);
  if (!/^### Fonti$/m.test(g.body)) out.push('manca la sezione "### Fonti"');
  return out;
}

async function main() {
  const servizi = new Set((await db.service.findMany({ select: { slug: true } })).map((s) => s.slug));
  const guide = fs.readdirSync(DIR).filter((f) => f.endsWith(".md")).map((f) => leggi(`${DIR}/${f}`)).filter((g) => !SOLO || g.slug === SOLO);
  const problemi = guide.flatMap((g) => controlla(g, servizi).map((p) => `${g.slug}: ${p}`));
  if (problemi.length) throw new Error(`niente importato:\n${problemi.join("\n")}`);

  const esito = { nuove: 0, aggiornate: 0, saltate: 0, dry: DRY };
  for (const { slug, title, description, body } of guide) {
    const esiste = await db.page.findUnique({ where: { slug }, select: { id: true, kind: true } });
    if (esiste && (!AGGIORNA || esiste.kind !== "blog")) {
      esito.saltate++;
    } else if (esiste) {
      if (!DRY) await db.page.update({ where: { slug }, data: { title, description, body } });
      esito.aggiornate++;
    } else {
      if (!DRY) await db.page.create({ data: { slug, kind: "blog", title, description, body, published: false } });
      esito.nuove++;
    }
  }
  console.log(JSON.stringify(esito));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; }).finally(() => db.$disconnect());

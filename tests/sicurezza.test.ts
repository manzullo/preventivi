// Controlli che non hanno bisogno del database.
import "./lib/prepara";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { azzera, consenti, ipDi } from "@/lib/limiti";
import { percorsoPubblico } from "@/lib/percorso-pubblico";
import { makeToken } from "@/lib/sessione-token";
import { oscuraContatti } from "@/modules/leads/etichette";
import { proxy } from "@/proxy";

const ADMIN = join(process.cwd(), "src/app/admin");
const file = (nome: RegExp, dir = ADMIN) => (readdirSync(dir, { recursive: true }) as string[]).filter((f) => nome.test(f)).map((f) => [f, readFileSync(join(dir, f), "utf8")] as const);

test("ogni pagina del pannello controlla l'accesso prima di leggere i dati", () => {
  const pagine = file(/page\.tsx$/, join(ADMIN, "(app)"));
  assert.ok(pagine.length > 20);
  for (const [nome, testo] of pagine) {
    const corpo = testo.slice(testo.indexOf("export default"));
    assert.match(corpo.slice(corpo.indexOf("await ")), /^await require(Admin|Ruolo|Scrittura)\(/, nome);
    assert.ok(!testo.includes("generateMetadata"), `${nome}: generateMetadata gira fuori dal controllo`);
  }
});

test("ogni azione del pannello controlla il permesso di scrivere", () => {
  const libere = ["login", "logout"];
  for (const [nome, testo] of file(/actions\.ts$/)) {
    for (const m of testo.matchAll(/^export async function (\w+)[^\n]*\n([\s\S]*?)^}/gm)) {
      if (libere.includes(m[1])) continue;
      assert.match(m[2].trimStart(), /^(const \w+ = )?await (guard|requireScrittura|requireRuolo)\(/, `${nome}: ${m[1]}`);
    }
    if (testo.includes("async function guard()")) assert.match(testo, /async function guard\(\) {\s+await (requireScrittura\(\)|requireRuolo\("owner"\));/, nome);
  }
});

test("il proxy ferma chi non è entrato", () => {
  const vai = (path: string, cookie?: string) => proxy(new NextRequest(`https://sito.test${path}`, { headers: cookie ? { cookie: `ma_admin=${cookie}` } : {} })).headers.get("location");
  assert.match(vai("/admin/lead/")!, /\/admin\/login\/$/);
  assert.match(vai("/admin/", `${makeToken("a@b.it").slice(0, -1)}x`)!, /login/);
  assert.match(vai("/admin/", makeToken("a@b.it", "owner", -1))!, /login/);
  assert.equal(vai("/admin/lead/", makeToken("a@b.it")), null);
  assert.equal(vai("/admin/login/"), null);
  assert.equal(vai("/preventivo/"), null);
});

test("prima dell'accettazione i contatti nel testo si nascondono, prezzi e date no", () => {
  for (const x of ["347 1234567", "347.123.45.67", "+39 347 1234567", "0039 06 12345678", "06 1234567", "02/12345678", "mario.rossi@gmail.com"]) {
    assert.ok(!oscuraContatti(`Chiamate ${x} grazie`)!.includes(x), x);
  }
  for (const x of ["1.000 – 5.000 €", "3.000.000", "3000 - 5000 euro", "35000 euro", "il 03/05/2026", "30 x 40 cm", "00186 Roma", "320 mq"]) {
    assert.equal(oscuraContatti(x), x);
  }
});

test("i link personali non finiscono nelle statistiche", () => {
  assert.equal(percorsoPubblico("/lead/abc123/"), "/lead/");
  assert.equal(percorsoPubblico("/richiesta/abc/?k=firma"), "/richiesta/");
  assert.equal(percorsoPubblico("/idraulici/roma/?utm_source=x&token=y"), "/idraulici/roma/?utm_source=x");
  assert.equal(percorsoPubblico(null), null);
});

test("i limiti contano, scadono e si azzerano", () => {
  const k = "prova";
  for (let i = 0; i < 3; i++) assert.ok(consenti("linkEmail", k, 0));
  assert.ok(!consenti("linkEmail", k, 1));
  assert.ok(consenti("linkEmail", k, 3_600_001));
  azzera("linkEmail", k);
  assert.ok(consenti("linkEmail", null));
  assert.equal(ipDi(new Headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" })), "2.2.2.2");
});

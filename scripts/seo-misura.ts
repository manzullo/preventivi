// Quante pagine lascia fuori da Google la regola delle pagine magre. Solo
// lettura. Le soglie sono quelle del pannello, e si possono provare qui:
//   npm run seo:misura
//   npm run seo:misura -- --elenco 8 --recensioni 1 --descrizione 200 --pagina 3
import "./lib/env";
import { db } from "../src/lib/db";
import { seoSchema, settings } from "../src/lib/settings";
import { misuraIndicizzazione } from "../src/modules/directory/indicizzazione";
import { argomenti } from "./lib/siti";

const { opt } = argomenti();

async function main() {
  const s = await settings.seo();
  const soglie = seoSchema.parse({
    noindexAttivo: true,
    minSchedeElenco: opt("--elenco", String(s.minSchedeElenco)),
    minRecensioniScheda: opt("--recensioni", String(s.minRecensioniScheda)),
    minDescrizioneScheda: opt("--descrizione", String(s.minDescrizioneScheda)),
    minRecensioniPagina: opt("--pagina", String(s.minRecensioniPagina)),
  });
  console.log(`regola ${s.noindexAttivo ? "attiva" : "spenta"} nel pannello; soglie provate: ${JSON.stringify(soglie)}`);
  console.table(await misuraIndicizzazione(soglie));
}

main().catch((e) => { console.error(String(e)); process.exit(1); }).finally(() => db.$disconnect());

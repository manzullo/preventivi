// L'articolo intero: titolo, corpo e invito finale. Lo usano la pagina pubblica
// del blog e l'anteprima delle bozze in admin, così chi approva una bozza vede
// esattamente quello che uscirà.
import { QuoteButton } from "@/components/QuoteCta";
import { Kicker } from "@/design/ui";
import { CTA_MICRO } from "@/lib/cta";
import { db } from "@/lib/db";
import { articoli, paths } from "@/lib/site";
import { ArticleBody, richiestaDi } from "@/modules/content/blocks";

export type ArticoloProps = { title: string; description: string | null; body: string; date: Date };

export async function Articolo({ title, description, body, date }: ArticoloProps) {
  const richiesta = richiestaDi(body);
  const service = richiesta.servizio
    ? await db.service.findUnique({ where: { slug: richiesta.servizio }, select: { singular: true, gender: true } })
    : null;
  return (
    <>
      <article className="max-w-3xl">
        <Kicker className="mb-2">{date.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" })}</Kicker>
        <h1 className="t-h1">{title}</h1>
        {description && <p className="t-lead mt-3">{description}</p>}
        <ArticleBody body={body} />
      </article>
      <aside className="mt-14 max-w-3xl rounded-panel bg-surface p-8">
        <p className="t-title">{service ? `Cerchi ${articoli(service.singular, service.gender).un}?` : "Vuoi una selezione di professionisti per il tuo progetto?"}</p>
        <p className="t-body mt-1 mb-5 text-ink-2">{CTA_MICRO}</p>
        <QuoteButton href={paths.quote(richiesta)} position="blog" label="Chiedi un preventivo" />
      </aside>
    </>
  );
}

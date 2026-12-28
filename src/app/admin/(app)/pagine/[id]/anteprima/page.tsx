// Anteprima di un articolo prima di pubblicarlo: la pagina pubblica delle bozze
// risponde 404, qui la vede solo chi è entrato in admin (il controllo è nel layout).
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { Articolo } from "@/modules/content/Articolo";

export const dynamic = "force-dynamic";

export default async function AnteprimaArticolo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await db.page.findUnique({ where: { id } });
  if (!p || p.kind !== "blog") notFound();
  return (
    <div className="max-w-4xl">
      <Link href={`/admin/pagine/${p.id}/`} className="t-meta font-bold text-action">← Torna alla modifica</Link>
      <p className="mt-3 mb-8 rounded-slot bg-tonal px-4 py-2 text-sm font-semibold text-action">
        {p.published ? "Articolo pubblicato." : "Bozza: sul sito non si vede finché non spunti \"pubblicata\" e salvi."}
      </p>
      <Articolo title={p.title} description={p.description} body={p.body} date={p.publishedAt ?? new Date()} />
    </div>
  );
}

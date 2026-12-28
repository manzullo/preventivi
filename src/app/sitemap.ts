// Sitemap a pezzi da SITEMAP_CHUNK indirizzi (/sitemap/N.xml), con indice in
// /sitemap-index.xml. Cosa ci entra e con che data lo decide
// modules/directory/mappa.ts: mai una pagina che risponde 404 o noindex.

import type { MetadataRoute } from "next";
import { SITEMAP_CHUNK, absoluteUrl } from "@/lib/site";
import { vociSitemap } from "@/modules/directory/mappa";

export const revalidate = 3600;

export async function sitemapChunkCount(): Promise<number> {
  return Math.max(1, Math.ceil((await vociSitemap()).length / SITEMAP_CHUNK));
}

export async function generateSitemaps() {
  const n = await sitemapChunkCount();
  return Array.from({ length: n }, (_, id) => ({ id }));
}

export default async function sitemap(props: { id: Promise<string> | string }): Promise<MetadataRoute.Sitemap> {
  const start = (Number(await props.id) || 0) * SITEMAP_CHUNK;
  const voci = (await vociSitemap()).slice(start, start + SITEMAP_CHUNK);
  return voci.map((v) => ({ ...v, url: absoluteUrl(v.url) }));
}

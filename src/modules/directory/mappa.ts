// Le voci della sitemap: solo pagine che esistono e che vogliamo indicizzate,
// con la data in cui il loro contenuto è cambiato davvero.
//
// La data conta: Google la usa per decidere cosa rileggere, e smette di
// crederci se è la stessa per tutte le pagine o si muove senza che cambi
// niente. Dove non la sappiamo non la scriviamo.

import { db } from "@/lib/db";
import { settings } from "@/lib/settings";
import { paths } from "@/lib/site";
import { slugify } from "@/modules/ingest/normalize";
import { parseExternal } from "@/modules/ranking/score";
import { elencoIndicizzabile, recensioniIndicizzabili, recensioniLeggibili, schedaIndicizzabile } from "./indicizzazione";
import { competenze, coppieCompetenzaCitta } from "./skills";

export type Voce = { url: string; lastModified?: Date; changeFrequency: "weekly" | "monthly"; priority: number };

const STATICHE = [paths.home(), paths.methodology(), "/cerca/", "/per-professionisti/", "/chi-siamo/", "/rivendica/", "/recensioni/", "/mappa/", "/competenze/"];

/**
 * Fino a questo giorno updatedAt non dice niente: il ricalcolo dei punteggi e
 * delle pagine riscriveva tutte le righe, e l'ultimo giro le ha segnate tutte
 * al 9 ottobre 2026. Per quelle righe la data si ricava dagli altri campi.
 */
const DATE_BUONE_DAL = new Date("2026-10-10T00:00:00Z");

const ultima = (...date: (Date | null | undefined)[]): Date | undefined => {
  const buone = date.filter((d): d is Date => d instanceof Date && !Number.isNaN(d.getTime()));
  return buone.length ? new Date(Math.max(...buone.map((d) => d.getTime()))) : undefined;
};
const seBuona = (d: Date) => (d >= DATE_BUONE_DAL ? d : null);

/** Tutte le voci, sempre nello stesso ordine: la sitemap a pezzi ne prende una fetta. */
export async function vociSitemap(): Promise<Voce[]> {
  const [seo, schede, leggibili, citta, elenchi, cms, alias, skill, coppie] = await Promise.all([
    settings.seo(),
    db.agency.findMany({
      where: { published: true },
      select: {
        id: true, slug: true, cityId: true, description: true, reviewCount: true, claimed: true, verified: true, skills: true,
        externalRatings: true, createdAt: true, publishedAt: true, claimedAt: true, updatedAt: true,
        services: { select: { serviceId: true } },
      },
      orderBy: { slug: "asc" },
    }),
    recensioniLeggibili(),
    db.city.findMany({ select: { id: true, slug: true, isCapital: true, capitalSlug: true, regionId: true, region: { select: { slug: true } } } }),
    db.landingPage.findMany({
      where: { published: true },
      select: { path: true, kind: true, serviceId: true, cityId: true, resultCount: true, updatedAt: true, metaTitle: true, metaDescription: true, intro: true, city: { select: { slug: true } } },
      orderBy: { path: "asc" },
    }),
    db.page.findMany({ where: { published: true }, select: { slug: true, kind: true, updatedAt: true }, orderBy: { slug: "asc" } }),
    // Gli altri modi di chiamare un servizio, quelli che hanno un testo proprio.
    db.serviceAlias.findMany({ where: { published: true, intro: { not: null }, service: { active: true } }, select: { slug: true, serviceId: true }, orderBy: { slug: "asc" } }),
    competenze(),
    coppieCompetenzaCitta(),
  ]);

  const cittaPerId = new Map(citta.map((c) => [c.id, c]));
  const capoluoghi = new Map(citta.filter((c) => c.isCapital).map((c) => [c.slug, c]));

  // Un elenco cambia quando cambia una delle sue schede: la data di ogni scheda
  // si segna su tutti gli elenchi che la contengono, con lo stesso perimetro di
  // rebuildLandingPages (il capoluogo comprende i suoi comuni).
  const elencoCambiato = new Map<string, Date>();
  const segna = (chiave: string, d: Date) => {
    const gia = elencoCambiato.get(chiave);
    if (!gia || d > gia) elencoCambiato.set(chiave, d);
  };
  const dataScheda = new Map<string, Date>();
  for (const a of schede) {
    const d = ultima(
      a.createdAt, a.publishedAt, a.claimedAt, seBuona(a.updatedAt), leggibili.get(a.id)?.ultima,
      ...parseExternal(a.externalRatings).map((e) => (e.fetchedAt ? new Date(e.fetchedAt) : null)),
    )!;
    dataScheda.set(a.id, d);
    const sua = a.cityId ? cittaPerId.get(a.cityId) : undefined;
    const capoluogo = sua && !sua.isCapital && sua.capitalSlug ? capoluoghi.get(sua.capitalSlug) : undefined;
    const zone = [sua, capoluogo].filter((c) => c !== undefined);
    for (const c of zone) segna(`c:${c.id}`, d);
    if (sua?.region) segna(`r:${paths.region(sua.region.slug)}`, d);
    for (const { serviceId } of a.services) {
      segna(`s:${serviceId}`, d);
      for (const c of zone) segna(`s:${serviceId}|c:${c.id}`, d);
    }
    for (const nome of Array.isArray(a.skills) ? a.skills : []) {
      const k = `k:${slugify(String(nome).trim())}`;
      segna(k, d);
      for (const c of zone) segna(`${k}|${c.slug}`, d);
    }
  }

  const dataElenco = (p: (typeof elenchi)[number]): Date | undefined => {
    const chiave =
      p.kind === "region" ? `r:${p.path}`
      : p.serviceId && p.cityId ? `s:${p.serviceId}|c:${p.cityId}`
      : p.serviceId ? `s:${p.serviceId}`
      : `c:${p.cityId}`;
    // Titolo, descrizione o testo scritti a mano dal pannello cambiano la pagina.
    const aMano = p.metaTitle || p.metaDescription || p.intro ? seBuona(p.updatedAt) : null;
    return ultima(elencoCambiato.get(chiave), aMano);
  };

  const elenchiBuoni = elenchi.filter((p) => p.kind === "alternative" || elencoIndicizzabile(p.resultCount, seo));
  const servizioBuono = new Map(elenchiBuoni.filter((p) => p.kind === "service").map((p) => [p.serviceId, p]));
  const cittaDelServizio = elenchiBuoni.filter((p) => p.kind === "service_city" && p.city);

  const settimanale = (url: string, priority: number, lastModified?: Date): Voce => ({ url, priority, lastModified, changeFrequency: "weekly" });
  const mensile = (url: string, priority: number, lastModified?: Date): Voce => ({ url, priority, lastModified, changeFrequency: "monthly" });

  return [
    ...STATICHE.map((url, i) => settimanale(url, i === 0 ? 1 : 0.6)),
    ...skill.map((c) => settimanale(paths.skill(c.slug), 0.6, elencoCambiato.get(`k:${c.slug}`))),
    ...coppie.map((x) => settimanale(paths.skillCity(x.skill, x.citta), 0.6, elencoCambiato.get(`k:${x.skill}|${x.citta}`))),
    ...alias.flatMap((a) => {
      const servizio = servizioBuono.get(a.serviceId);
      return servizio ? [settimanale(`/${a.slug}/`, 0.6, dataElenco(servizio))] : [];
    }),
    ...cittaDelServizio.flatMap((p) =>
      alias.filter((a) => a.serviceId === p.serviceId).map((a) => settimanale(`/${a.slug}/${p.city!.slug}/`, 0.6, dataElenco(p))),
    ),
    ...(cms.some((p) => p.kind === "blog") ? [settimanale("/blog/", 0.6, ultima(...cms.filter((p) => p.kind === "blog").map((p) => p.updatedAt)))] : []),
    ...cms.map((p) => settimanale(p.kind === "blog" ? `/blog/${p.slug}/` : `/${p.slug}/`, 0.6, p.updatedAt)),
    ...elenchiBuoni.map((p) => settimanale(p.path, p.kind === "service_city" ? 0.8 : 0.7, p.kind === "alternative" ? undefined : dataElenco(p))),
    ...schede.flatMap((a) => {
      if (!schedaIndicizzabile(a, seo)) return [];
      const d = dataScheda.get(a.id);
      const voci = [mensile(paths.agency(a.slug), 0.5, d)];
      if (a.reviewCount > 0 && recensioniIndicizzabili(a, leggibili.get(a.id)?.quante ?? 0, seo)) voci.push(mensile(`${paths.agency(a.slug)}recensioni/`, 0.4, d));
      return voci;
    }),
  ];
}

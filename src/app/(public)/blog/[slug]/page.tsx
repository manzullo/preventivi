import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { JsonLd } from "@/components/JsonLd";
import { db } from "@/lib/db";
import { excerpt } from "@/lib/markdown";
import { SITE_NAME, absoluteUrl } from "@/lib/site";
import { Articolo } from "@/modules/content/Articolo";
import { pageMeta } from "@/modules/directory/seo";

export const revalidate = 3600;

type Params = Promise<{ slug: string }>;

async function getPost(slug: string) {
  return db.page.findFirst({ where: { slug, kind: "blog", published: true } });
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const p = await getPost(slug);
  if (!p) return {};
  return pageMeta({ title: p.title, description: p.description ?? excerpt(p.body), path: `/blog/${p.slug}/` });
}

export default async function BlogPost({ params }: { params: Params }) {
  const { slug } = await params;
  const p = await getPost(slug);
  if (!p) notFound();
  const date = p.publishedAt ?? p.createdAt;
  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Blog", href: "/blog/" }, { name: p.title, href: `/blog/${p.slug}/` }]} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BlogPosting",
          headline: p.title,
          description: p.description ?? excerpt(p.body),
          datePublished: date.toISOString(),
          dateModified: p.updatedAt.toISOString(),
          mainEntityOfPage: absoluteUrl(`/blog/${p.slug}/`),
          inLanguage: "it-IT",
          author: { "@type": "Organization", name: SITE_NAME, url: absoluteUrl("/") },
          publisher: { "@type": "Organization", name: SITE_NAME, url: absoluteUrl("/") },
        }}
      />
      <Articolo title={p.title} description={p.description} body={p.body} date={date} />
    </div>
  );
}

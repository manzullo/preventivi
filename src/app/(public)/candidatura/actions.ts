"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { consenti, ipDi } from "@/lib/limiti";
import { EMAIL_RE } from "@/modules/leadforms/schema";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

export async function submitApplication(fd: FormData) {
  if (s(fd, "hp")) redirect("/candidatura/?ok=1");
  const name = s(fd, "name");
  const email = s(fd, "email");
  if (!name || !EMAIL_RE.test(email) || fd.get("consenso") !== "on") redirect(`/candidatura/?errore=${encodeURIComponent("Compila nome, email valida e consenso")}`);
  if (!consenti("candidatura", ipDi(await headers()))) redirect(`/candidatura/?errore=${encodeURIComponent("Troppi invii: riprova tra un'ora")}`);
  await db.application.create({
    data: {
      name: name.slice(0, 200),
      website: s(fd, "website").slice(0, 300) || null,
      email: email.toLowerCase(),
      phone: s(fd, "phone").slice(0, 40) || null,
      citySlug: s(fd, "city").slice(0, 80) || null,
      services: fd.getAll("services").map(String).slice(0, 10) as unknown as Prisma.InputJsonValue,
      message: s(fd, "message").slice(0, 2000) || null,
    },
  });
  await db.analyticsEvent.create({ data: { type: "application_submit", path: "/candidatura/" } });
  redirect("/candidatura/?ok=1");
}

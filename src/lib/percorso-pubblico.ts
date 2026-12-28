// Alcuni indirizzi sono chiavi: /lead/{token}/ apre una richiesta al
// professionista, /richiesta/{id}/?k= la apre al cliente. Nelle statistiche
// non devono finire interi, altrimenti chi legge i numeri può aprire i dati.

const RISERVATI = ["lead", "richiesta", "rivendica", "grazie", "area", "admin", "oauth"];
const CHIAVI = ["token", "k", "lead", "code", "email", "pw"];

export function percorsoPubblico<T extends string | null | undefined>(path: T): T | string {
  if (!path) return path;
  const [prima, query = ""] = path.split("#")[0].split("?");
  const primo = prima.split("/")[1] ?? "";
  if (RISERVATI.includes(primo)) return `/${primo}/`;
  if (!query) return prima;
  const q = new URLSearchParams(query);
  for (const k of CHIAVI) q.delete(k);
  const s = q.toString();
  return s ? `${prima}?${s}` : prima;
}

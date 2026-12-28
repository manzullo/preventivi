// Budget e tempi come li legge una persona: nel database ci sono i codici del
// modulo ("gt5000", "now"). Usate da pagine, email e notifiche.

const BUDGET: Record<string, string> = { lt200: "meno di 200 €", "200-1000": "200 – 1.000 €", "1000-5000": "1.000 – 5.000 €", gt5000: "oltre 5.000 €", unknown: "da definire" };
const TEMPI: Record<string, string> = { urgent: "urgente", now: "entro una settimana", "1m": "entro un mese", "3m": "entro tre mesi", explore: "tempi flessibili" };

// Un modulo cambiato dal pannello può avere altri valori: si mostrano così come sono.
export const budgetLeggibile = (v: string | null | undefined): string | null => (v ? (BUDGET[v] ?? v) : null);
export const tempiLeggibili = (v: string | null | undefined): string | null => (v ? (TEMPI[v] ?? v) : null);

/** Solo valori noti: per chi legge le statistiche, dove il testo libero non deve uscire. */
export const soloNoto = (v: string | null | undefined): string | null => (v && (v in BUDGET || v in TEMPI) ? v : v ? "altro" : null);

const NASCOSTO = "[contatto visibile dopo l'accettazione]";

/**
 * Toglie email e numeri di telefono da un testo scritto dal cliente. Prima
 * dell'accettazione il professionista vede il lavoro, non i contatti, e molti
 * scrivono "chiamatemi al 333..." dentro la descrizione. Prezzi, misure e date restano.
 */
export function oscuraContatti(testo: string | null | undefined): string | null {
  if (!testo) return null;
  return testo
    .replace(/[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi, NASCOSTO)
    .replace(/(?<![\d.,])(?:\+|00)\s?\d{1,3}(?:[\s./-]{0,2}\d){6,12}(?!\d)/g, NASCOSTO)
    .replace(/(?<![\d.,])[03]\d(?:[\s./-]?\d){6,9}(?!\d)/g, (m) => {
      const cifre = m.replace(/\D/g, "");
      if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(m)) return m; // una data
      if (/^\d{1,3}(\.\d{3})+$/.test(m)) return m; // una cifra con i punti
      // Cellulare da 9-10 cifre, fisso da 8 a 11.
      return (cifre[0] === "3" ? cifre.length >= 9 && cifre.length <= 10 : cifre.length >= 8) ? NASCOSTO : m;
    });
}

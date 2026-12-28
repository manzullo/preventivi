// Server di posta finto: raccoglie le email in memoria, non spedisce niente.
import { createServer, type Server } from "node:net";
import { settings, smtpSchema } from "@/lib/settings";

export type Lettera = { a: string[]; testo: string };

export async function accendiPosta() {
  const lettere: Lettera[] = [];
  const server: Server = createServer((s) => {
    let a: string[] = [];
    let dati = false;
    let resto = "";
    let corpo: string[] = [];
    s.setEncoding("utf8");
    s.on("error", () => undefined);
    s.write("220 finto\r\n");
    s.on("data", (t: string) => {
      resto += t;
      const righe = resto.split("\r\n");
      resto = righe.pop() ?? "";
      for (const r of righe) {
        if (dati) {
          if (r !== ".") { corpo.push(r); continue; }
          dati = false;
          lettere.push({ a, testo: leggi(corpo.join("\r\n")) });
          a = [];
          corpo = [];
          s.write("250 ok\r\n");
        } else if (/^DATA/i.test(r)) { dati = true; s.write("354 vai\r\n"); }
        else if (/^QUIT/i.test(r)) s.end("221 ciao\r\n");
        else {
          const m = /^RCPT TO:<(.+?)>/i.exec(r);
          if (m) a.push(m[1]);
          s.write("250 ok\r\n");
        }
      }
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const { port } = server.address() as { port: number };
  await settings.saveSmtp(smtpSchema.parse({ host: "127.0.0.1", port, from: "prova@sito.test" }));
  return { lettere, per: (chi: string) => lettere.filter((l) => l.a.includes(chi)), spegni: () => new Promise<void>((ok) => server.close(() => ok())) };
}

/** Il testo della lettera, decodificato (nodemailer usa quoted-printable o base64). */
function leggi(grezzo: string): string {
  const i = grezzo.indexOf("\r\n\r\n");
  const testa = grezzo.slice(0, i);
  const corpo = grezzo.slice(i + 4);
  if (/base64/i.test(testa)) return Buffer.from(corpo, "base64").toString("utf8");
  if (/quoted-printable/i.test(testa)) return Buffer.from(corpo.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8");
  return corpo;
}

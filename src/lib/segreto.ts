// La chiave con cui si firmano cookie e link e si cifrano i segreti.
// In produzione deve esserci: con il valore di ripiego, scritto nel codice,
// chiunque potrebbe fabbricarsi un cookie da proprietario.
export function appSecret(): string {
  const s = process.env.APP_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("APP_SECRET mancante: va impostata nel .env del server");
  return "dev-secret-change-me";
}

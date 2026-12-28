// Proxy (ex middleware): due compiti.
// 1. Assegna una volta per sessione il bucket A/B (0-99) con cui le pagine
//    scelgono la variante di form, senza redirect.
// 2. Prima barriera del pannello: senza un cookie valido la richiesta non
//    arriva nemmeno alla pagina. La seconda barriera è requireAdmin() dentro
//    ogni pagina: servono entrambe, il layout da solo non protegge i dati.
import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, verifyToken } from "@/lib/sessione-token";

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (/^\/admin\/login\/?$/.test(pathname) || verifyToken(req.cookies.get(ADMIN_COOKIE)?.value)) return NextResponse.next();
    const login = req.nextUrl.clone();
    login.pathname = "/admin/login/";
    login.search = "";
    return NextResponse.redirect(login);
  }
  const res = NextResponse.next();
  if (!req.cookies.get("ma_ab")) {
    res.cookies.set("ma_ab", String(Math.floor(Math.random() * 100)), { path: "/", maxAge: 60 * 60 * 24 * 30, sameSite: "lax" });
  }
  return res;
}

export const config = { matcher: ["/preventivo/:path*", "/embed/:path*", "/admin/:path*"] };

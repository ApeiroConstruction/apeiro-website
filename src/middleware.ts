import { NextResponse, type NextRequest } from "next/server";

/**
 * Password screens (the browser's built-in sign-in box). Any username works; only the password is checked.
 *
 * 1. Staff-only pages (the email signature maker): always locked with SIGNATURE_PASSWORD from Netlify.
 *    If that variable is not set, the page stays locked for everyone (it never falls open).
 * 2. Pre-launch review password for the whole site: active only when the site is built in "prelaunch"
 *    mode AND a PREVIEW_PASSWORD is set in Netlify (see next.config.ts). On the live site it is off,
 *    so it can never block Google.
 *
 * Only SHA-256 hashes are built into the site, never the passwords themselves.
 */
const PREVIEW_HASH = process.env.PREVIEW_PASSWORD_SHA256 || "";
const SIGNATURE_HASH = process.env.SIGNATURE_PASSWORD_SHA256 || "";

/** Pages that always need the staff password. */
const STAFF_PATHS = ["/email-signature"];

async function sha256Hex(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function passwordMatches(req: NextRequest, hash: string) {
  if (!hash) return false;
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Basic ")) return false;
  try {
    const decoded = atob(auth.slice(6));
    const password = decoded.slice(decoded.indexOf(":") + 1).trim();
    return !!password && (await sha256Hex(password)) === hash;
  } catch {
    return false; // malformed header: show the prompt again
  }
}

function askForPassword(realm: string, message: string) {
  return new NextResponse(message, {
    status: 401,
    headers: {
      "WWW-Authenticate": `Basic realm="${realm}", charset="UTF-8"`,
      "X-Robots-Tag": "noindex, nofollow",
      "Cache-Control": "no-store",
    },
  });
}

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname.replace(/\/+$/, "").toLowerCase();

  if (STAFF_PATHS.some((p) => path === p || path.startsWith(p + "/"))) {
    if (await passwordMatches(req, SIGNATURE_HASH)) {
      const res = NextResponse.next();
      res.headers.set("Cache-Control", "no-store");
      return res;
    }
    return askForPassword("Apeiro staff", "This page is for Apeiro staff only.");
  }

  if (!PREVIEW_HASH) return NextResponse.next();
  if (await passwordMatches(req, PREVIEW_HASH)) return NextResponse.next();
  return askForPassword("Apeiro website preview", "This preview is password protected.");
}

export const config = {
  // Skip build files and fonts (they hold nothing private and are only requested by unlocked pages).
  // /api/health stays reachable so the daily keep-awake check works during the password period.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/health).*)"],
};

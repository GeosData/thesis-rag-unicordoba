export interface GateEnv {
  ADMIN_USER_IDS?: string;
  ALLOWED_EMAILS?: string;
  AUTH_ORIGIN?: string;
}

export interface GateOptions {
  canonicalHost: string;
  appName?: string;
  cacheTtlSeconds?: number;
  cache?: Cache;
  fetcher?: typeof fetch;
}

interface GateContext {
  request: Request;
  env: GateEnv;
  next: () => Promise<Response>;
  waitUntil?: (promise: Promise<unknown>) => void;
}

interface SessionUser {
  id: string;
  email: string;
}

const DEFAULT_AUTH_ORIGIN = "https://auth.geosdata.com";
const SESSION_COOKIES = ["__Secure-better-auth.session_token", "better-auth.session_token"];
const SIGN_OUT_PATH = "/_auth/sign-out";
const CACHE_ORIGIN = "https://internal-gate.cache";

function list(value: string | undefined): string[] {
  return (value || "").split(",").map((s) => s.trim()).filter(Boolean);
}

export function readSessionCookie(cookieHeader: string): string | null {
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (SESSION_COOKIES.includes(name) && value) return value;
  }
  return null;
}

export async function sessionCacheKey(cookieValue: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cookieValue));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${CACHE_ORIGIN}/session/${hex}`;
}

export function isAllowed(env: GateEnv, user: SessionUser): boolean {
  if (list(env.ADMIN_USER_IDS).includes(user.id)) return true;
  const email = user.email.toLowerCase();
  return Boolean(email) && list(env.ALLOWED_EMAILS).some((allowed) => allowed.toLowerCase() === email);
}

function loginRedirect(authOrigin: string, url: URL): Response {
  const location = `${authOrigin}/login?callbackURL=${encodeURIComponent(url.href)}`;
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}

async function resolveUser(context: GateContext, cookieValue: string, authOrigin: string, opts: GateOptions): Promise<SessionUser | null> {
  const { request } = context;
  const cache = opts.cache ?? (globalThis as unknown as { caches: { default: Cache } }).caches.default;
  const key = await sessionCacheKey(cookieValue);
  const hit = await cache.match(key);
  if (hit) return (await hit.json()) as SessionUser;

  const res = await (opts.fetcher ?? fetch)(`${authOrigin}/api/auth/get-session`, {
    headers: { Cookie: request.headers.get("Cookie") || "", Accept: "application/json" },
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as { user?: { id?: string; email?: string } } | null;
  if (!data?.user?.id) return null;

  const user: SessionUser = { id: data.user.id, email: data.user.email || "" };
  const ttl = opts.cacheTtlSeconds ?? 300;
  const entry = new Response(JSON.stringify(user), {
    headers: { "Content-Type": "application/json", "Cache-Control": `max-age=${ttl}` },
  });
  const put = cache.put(key, entry);
  if (context.waitUntil) context.waitUntil(put);
  else await put;
  return user;
}

async function signOut(request: Request, authOrigin: string, opts: GateOptions): Promise<Response> {
  const url = new URL(request.url);
  const res = await (opts.fetcher ?? fetch)(`${authOrigin}/api/auth/sign-out`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: request.headers.get("Cookie") || "", Origin: url.origin },
    body: "{}",
  });
  const out = new Response(null, { status: 303, headers: { Location: `${url.origin}/`, "Cache-Control": "no-store" } });
  for (const cookie of res.headers.getSetCookie?.() ?? []) out.headers.append("Set-Cookie", cookie);
  return out;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function forbiddenPage(appName: string, email: string): Response {
  const who = email ? `<p class="who">Entraste como <strong>${escapeHtml(email)}</strong>.</p>` : "";
  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Sin acceso · ${escapeHtml(appName)}</title>
<style>
  :root{--bg:#f3f1ec;--card:#fff;--ink:#1d1a16;--muted:#5f584d;--line:#e3ded4;--accent:#1f6f54;--accent-deep:#134536;--danger:#a8382b;--danger-soft:#fbe9e6}
  *{box-sizing:border-box;margin:0}
  body{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.5}
  main{width:100%;max-width:400px;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:32px 28px;box-shadow:0 4px 18px rgba(29,26,22,.06)}
  .badge{width:40px;height:40px;border-radius:12px;background:var(--danger-soft);color:var(--danger);display:flex;align-items:center;justify-content:center;margin-bottom:16px}
  .badge svg{width:20px;height:20px}
  .app{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:600;margin-bottom:6px}
  h1{font-size:1.2rem;letter-spacing:-.01em;margin-bottom:8px}
  p{color:var(--muted);font-size:.93rem}
  .who{margin-top:10px}
  .who strong{color:var(--ink);font-weight:600;word-break:break-all}
  form{margin-top:24px}
  button{width:100%;min-height:44px;font:inherit;font-weight:600;font-size:.92rem;border:0;border-radius:999px;background:var(--accent);color:#fff;cursor:pointer;transition:background-color .15s ease,transform .1s ease}
  button:hover{background:var(--accent-deep)}
  button:active{transform:scale(.97)}
  button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  @media (prefers-reduced-motion:reduce){button{transition:none}}
</style>
</head>
<body>
<main role="alert">
  <span class="badge" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 5 6v5.5c0 4.2 2.9 7.8 7 9 4.1-1.2 7-4.8 7-9V6z"/><path d="m9.5 9.5 5 5M14.5 9.5l-5 5"/></svg></span>
  <div class="app">${escapeHtml(appName)}</div>
  <h1>Tu cuenta no tiene acceso a esta herramienta</h1>
  <p>Es una herramienta interna y solo entran las cuentas autorizadas.</p>
  ${who}
  <form method="post" action="${SIGN_OUT_PATH}"><button type="submit">Salir y entrar con otra cuenta</button></form>
</main>
</body>
</html>`;
  return new Response(html, { status: 403, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function internalGate(context: GateContext, opts: GateOptions): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);

  if (url.hostname.endsWith(".pages.dev")) {
    return new Response(null, { status: 302, headers: { Location: `https://${opts.canonicalHost}${url.pathname}${url.search}`, "Cache-Control": "no-store" } });
  }

  const authOrigin = (env.AUTH_ORIGIN || DEFAULT_AUTH_ORIGIN).replace(/\/+$/, "");

  if (url.pathname === SIGN_OUT_PATH && request.method === "POST") return signOut(request, authOrigin, opts);

  const cookieValue = readSessionCookie(request.headers.get("Cookie") || "");
  if (!cookieValue) return loginRedirect(authOrigin, url);

  const user = await resolveUser(context, cookieValue, authOrigin, opts);
  if (!user) return loginRedirect(authOrigin, url);
  if (!isAllowed(env, user)) return forbiddenPage(opts.appName ?? opts.canonicalHost, user.email);

  return context.next();
}

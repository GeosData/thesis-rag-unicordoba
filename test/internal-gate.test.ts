import { test } from "node:test";
import assert from "node:assert/strict";
import { internalGate, readSessionCookie, sessionCacheKey } from "../functions/_lib/internal-gate.ts";

const ADMIN_ID = "admin-123";
const COOKIE_VALUE = "tok.signature";
const COOKIE = `theme=dark; __Secure-better-auth.session_token=${COOKIE_VALUE}`;

class MemoryCache {
  store = new Map<string, Response>();
  keys: string[] = [];
  async match(key: string) {
    const hit = this.store.get(key);
    return hit ? hit.clone() : undefined;
  }
  async put(key: string, res: Response) {
    this.keys.push(key);
    this.store.set(key, res.clone());
  }
}

function setup(opts: { user?: { id: string; email: string } | null; status?: number; env?: Record<string, string> } = {}) {
  const cache = new MemoryCache();
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    if (url.endsWith("/sign-out")) return new Response("{}", { status: 200, headers: { "Set-Cookie": "__Secure-better-auth.session_token=; Max-Age=0; Domain=geosdata.com; Path=/" } });
    return new Response(JSON.stringify(opts.user === undefined ? null : opts.user ? { user: opts.user } : null), { status: opts.status ?? 200 });
  }) as unknown as typeof fetch;
  let nextCalled = 0;
  const run = (url: string, init: RequestInit = {}) =>
    internalGate(
      {
        request: new Request(url, init),
        env: { ADMIN_USER_IDS: ADMIN_ID, ALLOWED_EMAILS: "Friend@Example.com", ...opts.env },
        next: async () => { nextCalled++; return new Response("static", { status: 200 }); },
      },
      { canonicalHost: "ideas.geosdata.com", appName: "Ideas", cache: cache as unknown as Cache, fetcher },
    );
  return { run, cache, calls, nextCount: () => nextCalled };
}

test("pages.dev host redirects to the canonical host keeping path and query", async () => {
  const { run, calls } = setup();
  const res = await run("https://scholar-rag.pages.dev/stats.html?x=1");
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), "https://ideas.geosdata.com/stats.html?x=1");
  assert.equal(calls.length, 0);
});

test("preview deployment hosts also redirect", async () => {
  const { run } = setup();
  const res = await run("https://abc123.scholar-rag.pages.dev/");
  assert.equal(res.headers.get("Location"), "https://ideas.geosdata.com/");
});

test("no session cookie redirects to Google login with the original URL", async () => {
  const { run, calls } = setup();
  const res = await run("https://ideas.geosdata.com/stats.html?q=a b", { headers: { Cookie: "theme=dark" } });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), "https://auth.geosdata.com/login?callbackURL=" + encodeURIComponent("https://ideas.geosdata.com/stats.html?q=a%20b"));
  assert.equal(calls.length, 0);
});

test("invalid session redirects to login and is not cached", async () => {
  const { run, cache } = setup({ user: null });
  const res = await run("https://ideas.geosdata.com/", { headers: { Cookie: COOKIE } });
  assert.equal(res.status, 302);
  assert.equal(cache.keys.length, 0);
});

test("auth outage redirects to login and is not cached", async () => {
  const { run, cache } = setup({ user: { id: ADMIN_ID, email: "" }, status: 503 });
  const res = await run("https://ideas.geosdata.com/", { headers: { Cookie: COOKIE } });
  assert.equal(res.status, 302);
  assert.equal(cache.keys.length, 0);
});

test("admin user id is allowed and the cookie is forwarded to get-session", async () => {
  const { run, calls, nextCount } = setup({ user: { id: ADMIN_ID, email: "josse@example.com" } });
  const res = await run("https://ideas.geosdata.com/", { headers: { Cookie: COOKIE } });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "static");
  assert.equal(nextCount(), 1);
  assert.equal(calls[0].url, "https://auth.geosdata.com/api/auth/get-session");
  assert.equal((calls[0].init.headers as Record<string, string>).Cookie, COOKIE);
});

test("allowed email matches case-insensitively", async () => {
  const { run } = setup({ user: { id: "someone", email: "friend@example.com" } });
  const res = await run("https://ideas.geosdata.com/", { headers: { Cookie: COOKIE } });
  assert.equal(res.status, 200);
});

test("user ids are compared case-sensitively", async () => {
  const { run } = setup({ user: { id: ADMIN_ID.toUpperCase(), email: "" } });
  const res = await run("https://ideas.geosdata.com/", { headers: { Cookie: COOKIE } });
  assert.equal(res.status, 403);
});

test("signed-in user not on the lists gets the Spanish 403 page", async () => {
  const { run, nextCount } = setup({ user: { id: "stranger", email: "x@<b>.com" } });
  const res = await run("https://ideas.geosdata.com/", { headers: { Cookie: COOKIE } });
  assert.equal(res.status, 403);
  const html = await res.text();
  assert.match(html, /Tu cuenta no tiene acceso a esta herramienta/);
  assert.match(html, /x@&lt;b&gt;\.com/);
  assert.match(html, /action="\/_auth\/sign-out"/);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(nextCount(), 0);
});

test("empty allow lists fail closed", async () => {
  const { run } = setup({ user: { id: ADMIN_ID, email: "friend@example.com" }, env: { ADMIN_USER_IDS: "", ALLOWED_EMAILS: "" } });
  const res = await run("https://ideas.geosdata.com/", { headers: { Cookie: COOKIE } });
  assert.equal(res.status, 403);
});

test("session is cached under a hash of the cookie value, never the raw cookie", async () => {
  const { run, calls, cache } = setup({ user: { id: ADMIN_ID, email: "" } });
  await run("https://ideas.geosdata.com/", { headers: { Cookie: COOKIE } });
  await run("https://ideas.geosdata.com/stats.html", { headers: { Cookie: COOKIE } });
  assert.equal(calls.length, 1);
  assert.equal(cache.keys.length, 1);
  assert.equal(cache.keys[0], await sessionCacheKey(COOKIE_VALUE));
  assert.match(cache.keys[0], /\/session\/[0-9a-f]{64}$/);
  assert.ok(!cache.keys[0].includes(COOKIE_VALUE));
  const cached = await cache.store.get(cache.keys[0])!.clone().text();
  assert.ok(!cached.includes(COOKIE_VALUE));
});

test("a different cookie value misses the cache", async () => {
  const { run, calls } = setup({ user: { id: ADMIN_ID, email: "" } });
  await run("https://ideas.geosdata.com/", { headers: { Cookie: COOKIE } });
  await run("https://ideas.geosdata.com/", { headers: { Cookie: "better-auth.session_token=other" } });
  assert.equal(calls.length, 2);
});

test("sign-out proxies to api-auth with origin and relays the clearing cookie", async () => {
  const { run, calls } = setup();
  const res = await run("https://ideas.geosdata.com/_auth/sign-out", { method: "POST", headers: { Cookie: COOKIE } });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "https://ideas.geosdata.com/");
  assert.match(res.headers.get("Set-Cookie") || "", /Max-Age=0/);
  assert.equal(calls[0].url, "https://auth.geosdata.com/api/auth/sign-out");
  assert.equal((calls[0].init.headers as Record<string, string>).Origin, "https://ideas.geosdata.com");
});

test("readSessionCookie supports the non-secure cookie name and ignores others", () => {
  assert.equal(readSessionCookie("better-auth.session_token=abc"), "abc");
  assert.equal(readSessionCookie("other=1; x=2"), null);
});

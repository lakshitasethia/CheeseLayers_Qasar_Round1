// Shared HTTP for connectors: http_cache (service role), 10s timeout, 1 retry, fixture fallback.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createAdminClient } from "@/lib/supabase/admin";

export const USER_AGENT = "PlacifyPlacementBot/1.0";

export class ConnectorError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Profiles a student syncs by hand: only long enough to absorb repeat clicks, so "Sync now" shows what they just did. */
export const SYNC_TTL_HOURS = 1 / 60;

type FetchOpts = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  ttlHours: number;
  /** Skip the cache read (ownership checks need a fresh profile). The fresh response is still cached. */
  fresh?: boolean;
};

export type HttpResult<T> = { status: number; body: T; cached: boolean; headers?: Headers };

const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

async function request(url: string, opts: FetchOpts): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: opts.method ?? "GET",
        headers: { "User-Agent": USER_AGENT, ...opts.headers },
        body: opts.body,
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status >= 500 && attempt === 0) continue; // one retry on server errors
      return res;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new ConnectorError(0, `network error for ${url}: ${lastErr instanceof Error ? lastErr.message : lastErr}`);
}

async function cached<T>(url: string, opts: FetchOpts, parse: (r: Response) => Promise<T>): Promise<HttpResult<T>> {
  const key = `${opts.method ?? "GET"} ${url} ${opts.body ? sha(opts.body) : ""}`.trim();
  const db = createAdminClient();
  if (!opts.fresh) {
    const { data } = await db.from("http_cache").select("status, body, fetched_at").eq("key", key).maybeSingle();
    if (data && Date.now() - Date.parse(data.fetched_at) < opts.ttlHours * 3600_000) {
      return { status: data.status, body: data.body as T, cached: true };
    }
  }
  const res = await request(url, opts);
  if (res.status === 403 || res.status === 429) throw new ConnectorError(res.status, `${res.status} from ${url}`);
  const body = await parse(res).catch(() => null as T);
  if (res.ok) {
    const { error } = await db.from("http_cache").upsert({ key, status: res.status, body, fetched_at: new Date().toISOString() });
    if (error) console.warn(`[http] cache write failed: ${error.message}`);
  }
  return { status: res.status, body, cached: false, headers: res.headers };
}

/** `pick` keeps (and caches) only part of a big response. */
export const fetchJSON = <T = unknown>(url: string, opts: FetchOpts, pick: (body: unknown) => T = (b) => b as T) => cached<T>(url, opts, async (r) => pick(await r.json()));
/** Text responses are cached as a JSON string. */
export const fetchText = (url: string, opts: FetchOpts) => cached<string>(url, opts, (r) => r.text());

/**
 * Run a live connector; on network failure or 403/429 fall back to data/fixtures/<connector>/<handle>.json
 * (recorded by `npm run record:fixtures`) and mark it source: 'fixture'.
 */
export async function withFixture<T extends object>(connector: string, handle: string, live: () => Promise<T>): Promise<T & { source: "live" | "fixture" }> {
  try {
    return { ...(await live()), source: "live" };
  } catch (e) {
    const fallback = e instanceof ConnectorError && (e.status === 0 || e.status === 403 || e.status === 429);
    if (!fallback) throw e;
    const file = path.join(process.cwd(), "data", "fixtures", connector, `${handle.toLowerCase()}.json`);
    const json = await readFile(file, "utf8").catch(() => null);
    if (!json) throw e;
    console.warn(`[${connector}] ${e.message}; using fixture ${file}`);
    return { ...(JSON.parse(json) as T), source: "fixture" };
  }
}

/** og:/JSON-LD/<title> scraping for badge and certificate pages. */
export function pageMeta(html: string) {
  const meta = (prop: string) =>
    new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, "i").exec(html)?.[1] ??
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, "i").exec(html)?.[1];
  const jsonLd: Record<string, unknown>[] = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const v = JSON.parse(m[1]);
      jsonLd.push(...(Array.isArray(v) ? v : [v]));
    } catch {
      /* malformed JSON-LD: ignore */
    }
  }
  return {
    ogTitle: decode(meta("og:title")),
    ogDescription: decode(meta("og:description")),
    title: decode(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]),
    jsonLd,
  };
}

const decode = (s: string | undefined) =>
  s?.replace(/&amp;/g, "&").replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim() || undefined;

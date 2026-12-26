// Codeforces official API: rating, contests, tags of accepted problems, profile fields (for the bio-code).
import { ConnectorError, fetchJSON, SYNC_TTL_HOURS, withFixture } from "./http";

type Cf<T> = { status: "OK" | "FAILED"; comment?: string; result: T };
type Info = { handle: string; rating?: number; maxRating?: number; rank?: string; firstName?: string; lastName?: string; organization?: string; city?: string };
type Sub = { verdict?: string; creationTimeSeconds: number; problem: { contestId?: number; index: string; name: string; tags: string[] } };

export type CodeforcesResult = {
  handle: string; profileUrl: string; rating: number | null; maxRating: number | null; rank: string | null; contests: number;
  acceptedCount: number; acceptedByTag: Record<string, number>; lastAcceptedAt: string | null;
  profileFields: { firstName: string; lastName: string; organization: string; city: string };
};

export async function fetchCodeforces(handle: string, opts: { fresh?: boolean } = {}) {
  return withFixture("codeforces", handle, () => fetchCodeforcesLive(handle, opts.fresh));
}

async function cf<T>(method: string, query: string, fresh: boolean): Promise<T> {
  const r = await fetchJSON<Cf<T>>(`https://codeforces.com/api/${method}?${query}`, { ttlHours: SYNC_TTL_HOURS, fresh });
  if (r.body?.status !== "OK") {
    const notFound = /not found/i.test(r.body?.comment ?? "");
    throw new ConnectorError(notFound ? 404 : r.status || 502, `Codeforces ${method}: ${r.body?.comment ?? `HTTP ${r.status}`}`);
  }
  return r.body.result;
}

async function fetchCodeforcesLive(handle: string, fresh = false): Promise<CodeforcesResult> {
  const h = encodeURIComponent(handle);
  const [info] = await cf<Info[]>("user.info", `handles=${h}`, fresh);
  if (fresh) {
    // Ownership check only needs the profile fields; skip the heavier calls.
    return { handle: info.handle, profileUrl: `https://codeforces.com/profile/${info.handle}`, rating: info.rating ?? null, maxRating: info.maxRating ?? null,
      rank: info.rank ?? null, contests: 0, acceptedCount: 0, acceptedByTag: {}, lastAcceptedAt: null, profileFields: fields(info) };
  }
  const rating = await cf<unknown[]>("user.rating", `handle=${h}`, false);
  const subs = await cf<Sub[]>("user.status", `handle=${h}&from=1&count=1000`, false);

  const seen = new Set<string>();
  const acceptedByTag: Record<string, number> = {};
  let last = 0;
  for (const s of subs) {
    if (s.verdict !== "OK") continue;
    last = Math.max(last, s.creationTimeSeconds);
    const id = `${s.problem.contestId ?? ""}${s.problem.index}:${s.problem.name}`;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const t of s.problem.tags) acceptedByTag[t] = (acceptedByTag[t] ?? 0) + 1;
  }
  return {
    handle: info.handle, profileUrl: `https://codeforces.com/profile/${info.handle}`, rating: info.rating ?? null, maxRating: info.maxRating ?? null,
    rank: info.rank ?? null, contests: rating.length, acceptedCount: seen.size, acceptedByTag,
    lastAcceptedAt: last ? new Date(last * 1000).toISOString() : null, profileFields: fields(info),
  };
}

const fields = (i: Info) => ({ firstName: i.firstName ?? "", lastName: i.lastName ?? "", organization: i.organization ?? "", city: i.city ?? "" });

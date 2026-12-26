// Credly badges and Coursera certificates. Ownership = recipient/learner name matches the student (nameMatch ≥ 0.8).
import { ConnectorError, fetchJSON, fetchText, pageMeta, SYNC_TTL_HOURS } from "./http";

const TTL = 24;

export type Badge = { name: string; issuer: string | null; issuedAt: string | null; expiresAt: string | null; url: string; recipientName: string | null };
export type Cert = { url: string; course: string | null; learnerName: string | null; valid: boolean };

type CredlyBadge = {
  id: string; issued_at?: string; expires_at?: string | null;
  badge_template?: { name?: string; issuer?: { entities?: { entity?: { name?: string } }[] } };
  issuer?: { entities?: { entity?: { name?: string } }[] };
  issued_to?: string; issued_to_first_name?: string; issued_to_last_name?: string;
};

/** Credly username → badges via the public badges.json; throws ConnectorError if that endpoint is unavailable. */
export async function fetchCredlyUser(username: string): Promise<Badge[]> {
  const r = await fetchJSON<{ data?: CredlyBadge[] }>(`https://www.credly.com/users/${encodeURIComponent(username)}/badges.json`, { ttlHours: SYNC_TTL_HOURS });
  if (r.status !== 200 || !Array.isArray(r.body?.data)) {
    throw new ConnectorError(r.status === 200 ? 502 : r.status, `Credly profile ${username}: HTTP ${r.status} — submit badge share URLs instead`);
  }
  return r.body.data.map((b) => ({
    name: b.badge_template?.name ?? "Credly badge",
    issuer: (b.issuer ?? b.badge_template?.issuer)?.entities?.[0]?.entity?.name ?? null,
    issuedAt: b.issued_at ?? null,
    expiresAt: b.expires_at ?? null,
    url: `https://www.credly.com/badges/${b.id}`,
    recipientName: b.issued_to ?? ([b.issued_to_first_name, b.issued_to_last_name].filter(Boolean).join(" ") || null),
  }));
}

/** A single badge share URL (credly.com/badges/<id>): JSON-LD/og meta, then the public badge JSON. */
export async function fetchCredlyBadge(url: string): Promise<Badge> {
  const id = /credly\.com\/badges\/([0-9a-f-]{36})/i.exec(url)?.[1];
  if (!id) throw new ConnectorError(400, `Not a Credly badge URL: ${url}`);
  const json = await fetchJSON<{ data?: CredlyBadge }>(`https://www.credly.com/badges/${id}.json`, { ttlHours: TTL }).catch(() => null);
  const b = json?.status === 200 ? json.body?.data : undefined;
  if (b) {
    return { name: b.badge_template?.name ?? "Credly badge", issuer: (b.issuer ?? b.badge_template?.issuer)?.entities?.[0]?.entity?.name ?? null,
      issuedAt: b.issued_at ?? null, expiresAt: b.expires_at ?? null, url: `https://www.credly.com/badges/${id}`,
      recipientName: b.issued_to ?? ([b.issued_to_first_name, b.issued_to_last_name].filter(Boolean).join(" ") || null) };
  }
  const page = await fetchText(`https://www.credly.com/badges/${id}`, { ttlHours: TTL });
  if (page.status !== 200) throw new ConnectorError(page.status, `Credly badge ${id}: HTTP ${page.status}`);
  const m = pageMeta(page.body);
  const ld = m.jsonLd.find((x) => x["@type"] === "EducationalOccupationalCredential" || x.name) as Record<string, unknown> | undefined;
  const title = (ld?.name as string | undefined) ?? m.ogTitle ?? m.title ?? null;
  // og:title is usually "<Badge> was issued by <Issuer> to <Recipient>."
  const issued = /^(.*?) was issued by (.*?) to (.*?)\.?$/.exec(m.ogTitle ?? m.title ?? "");
  return { name: issued?.[1] ?? title ?? "Credly badge", issuer: issued?.[2] ?? null, issuedAt: null, expiresAt: null,
    url: `https://www.credly.com/badges/${id}`, recipientName: issued?.[3] ?? null };
}

/** Coursera verify/share URL → course title and learner name from the public page. */
export async function fetchCourseraCert(url: string): Promise<Cert> {
  if (!/^https:\/\/(www\.)?coursera\.org\/(account\/accomplishments\/)?(verify|share|specialization|professional-cert)/i.test(url)
    && !/^https:\/\/(www\.)?coursera\.org\/account\/accomplishments\//i.test(url)) {
    throw new ConnectorError(400, `Not a Coursera certificate URL: ${url}`);
  }
  const page = await fetchText(url, { ttlHours: TTL });
  if (page.status !== 200 || typeof page.body !== "string") return { url, course: null, learnerName: null, valid: false };
  const m = pageMeta(page.body);
  const text = page.body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const learnerName = /Completed by\s+([A-Z][\p{L}.' -]{1,60}?)\s+(?:on|[A-Z][a-z]+ \d)/u.exec(text)?.[1]?.trim() ?? null;
  const course = (m.ogTitle ?? m.title ?? "").replace(/^Completion Certificate for\s+/i, "").replace(/\s*\|\s*Coursera\s*$/i, "").trim() || null;
  return { url, course, learnerName, valid: !!course };
}

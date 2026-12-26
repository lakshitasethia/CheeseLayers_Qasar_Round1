// LeetCode public GraphQL: solved counts by difficulty and topic tag, profile "About me" (for the bio-code).
import { ConnectorError, fetchJSON, SYNC_TTL_HOURS, withFixture } from "./http";

const QUERY = `query q($username: String!) {
  matchedUser(username: $username) {
    username
    profile { aboutMe ranking realName }
    submitStatsGlobal { acSubmissionNum { difficulty count } }
    tagProblemCounts {
      advanced { tagName tagSlug problemsSolved }
      intermediate { tagName tagSlug problemsSolved }
      fundamental { tagName tagSlug problemsSolved }
    }
  }
  recentAcSubmissionList(username: $username, limit: 20) { title titleSlug timestamp }
}`;

type Tag = { tagName: string; tagSlug: string; problemsSolved: number };
type Gql = {
  data?: {
    matchedUser: null | {
      username: string;
      profile: { aboutMe: string | null; ranking: number | null; realName: string | null };
      submitStatsGlobal: { acSubmissionNum: { difficulty: string; count: number }[] };
      tagProblemCounts: { advanced: Tag[]; intermediate: Tag[]; fundamental: Tag[] };
    };
    recentAcSubmissionList: { title: string; titleSlug: string; timestamp: string }[] | null;
  };
};

export type LeetcodeResult = {
  handle: string; profileUrl: string; totalSolved: number; byDifficulty: Record<string, number>; byTag: Record<string, number>;
  aboutMe: string; realName: string | null; ranking: number | null; lastAcceptedAt: string | null;
};

export async function fetchLeetcode(handle: string, opts: { fresh?: boolean } = {}) {
  return withFixture("leetcode", handle, () => fetchLeetcodeLive(handle, opts.fresh));
}

async function fetchLeetcodeLive(handle: string, fresh = false): Promise<LeetcodeResult> {
  const r = await fetchJSON<Gql>("https://leetcode.com/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://leetcode.com" },
    body: JSON.stringify({ query: QUERY, variables: { username: handle } }),
    ttlHours: SYNC_TTL_HOURS,
    fresh,
  });
  const u = r.body?.data?.matchedUser;
  if (!u) throw new ConnectorError(404, `LeetCode user ${handle} not found (or profile private)`);

  const byDifficulty = Object.fromEntries(u.submitStatsGlobal.acSubmissionNum.map((x) => [x.difficulty.toLowerCase(), x.count]));
  const byTag: Record<string, number> = {};
  for (const t of [...u.tagProblemCounts.advanced, ...u.tagProblemCounts.intermediate, ...u.tagProblemCounts.fundamental]) {
    byTag[t.tagSlug] = (byTag[t.tagSlug] ?? 0) + t.problemsSolved;
  }
  const last = Math.max(0, ...(r.body.data?.recentAcSubmissionList ?? []).map((s) => Number(s.timestamp)));
  return {
    handle: u.username, profileUrl: `https://leetcode.com/u/${u.username}/`, totalSolved: byDifficulty.all ?? 0, byDifficulty, byTag,
    aboutMe: u.profile.aboutMe ?? "", realName: u.profile.realName, ranking: u.profile.ranking,
    lastAcceptedAt: last ? new Date(last * 1000).toISOString() : null,
  };
}

// Mock drive exam rules shared by the server and the student screens (no imports, safe in the browser).
export const ATTEMPT_HOURS = 24; // an unfinished attempt disappears after this
export const MAX_SWITCHES = 5; // leaving the exam this many times ends it…
export const LOCK_HOURS = 24; // …and blocks mock drives for this long

const plusHours = (iso: string, h: number) => Date.parse(iso) + h * 3_600_000;

/** When an unfinished attempt runs out, in ms. */
export const attemptEnds = (startedAt: string) => plusHours(startedAt, ATTEMPT_HOURS);

/** When the student may take mock drives again, in ms; null if `lockedAt` no longer blocks them. */
export function blockedUntil(lockedAt: string | null | undefined, now = Date.now()): number | null {
  if (!lockedAt) return null;
  const until = plusHours(lockedAt, LOCK_HOURS);
  return until > now ? until : null;
}

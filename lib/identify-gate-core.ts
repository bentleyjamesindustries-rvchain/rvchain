// Daily-limit logic for the AI Identify feature.
// Pure: it only talks to the small UsageStore interface below, so it can be
// tested without any network. The real store (Vercel Blob) lives in identify-gate.ts.

export const IDENTIFY_LIMITS = {
  /** Identifications per signed-in user per America/New_York day. */
  perUserPerDay: 10,
  /** Identifications across all users per America/New_York day (safety cap). */
  globalPerDay: 200,
  /** Upload-review (moderation) checks per user per day. */
  reviewPerUserPerDay: 30,
  /** Listing-draft writes allowed per identification (first auto draft + edits). */
  adCallsPerTicket: 6,
  /** How long an identification ticket keeps working for listing drafts. */
  ticketMaxAgeMs: 2 * 60 * 60 * 1000,
} as const;

export type UsageStore = {
  /** Record one usage marker at this path. */
  add(path: string): Promise<void>;
  /** Count markers under a prefix, stopping early once the count exceeds `stopAfter`. */
  count(prefix: string, stopAfter: number): Promise<number>;
  remove(path: string): Promise<void>;
  /** Milliseconds since the marker was written, or null when it does not exist. */
  ageMs(path: string): Promise<number | null>;
};

export type GateUser = { id: string; moderator: boolean };

export type GateResult<T = object> =
  | ({ ok: true } & T)
  | { ok: false; status: 403 | 429; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** YYYY-MM-DD for the America/New_York calendar day. */
export function newYorkDay(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

const identPrefixDay = (day: string) => `ident/${day}/`;
const identPrefixUser = (day: string, userId: string) => `ident/${day}/${userId}/`;

const MSG_USER_LIMIT =
  "You've used all 10 of today's identifications. The limit resets at midnight Eastern time, so please try again tomorrow.";
const MSG_GLOBAL_LIMIT =
  "Identify has hit its daily limit across the whole site. Please try again tomorrow.";
const MSG_REVIEW_LIMIT =
  "You've reached today's limit for photo checks. Please try again tomorrow.";
const MSG_AD_LIMIT =
  "You've reached the limit for listing rewrites on this photo. Snap the part again to start fresh.";
const MSG_TICKET =
  "That identification has expired. Snap the part again to write a listing.";

/**
 * Reserve one identification (the photo ID plus its automatic listing draft).
 * Reserve first, then count: if two requests race, at worst both are refused.
 */
export async function reserveIdentification(
  store: UsageStore,
  user: GateUser,
  now: Date = new Date(),
  newId: () => string = () => crypto.randomUUID(),
): Promise<GateResult<{ ticket: string }>> {
  const day = newYorkDay(now);
  const ticket = newId();
  const path = `${identPrefixUser(day, user.id)}${ticket}`;
  await store.add(path);
  try {
    if (!user.moderator) {
      const mine = await store.count(
        identPrefixUser(day, user.id),
        IDENTIFY_LIMITS.perUserPerDay,
      );
      if (mine > IDENTIFY_LIMITS.perUserPerDay) {
        await store.remove(path);
        return { ok: false, status: 429, error: MSG_USER_LIMIT };
      }
    }
    const all = await store.count(identPrefixDay(day), IDENTIFY_LIMITS.globalPerDay);
    if (all > IDENTIFY_LIMITS.globalPerDay) {
      await store.remove(path);
      return { ok: false, status: 429, error: MSG_GLOBAL_LIMIT };
    }
  } catch (err) {
    await store.remove(path).catch(() => undefined);
    throw err;
  }
  return { ok: true, ticket };
}

/** Give an identification back (used when the AI call itself failed). */
export async function releaseIdentification(
  store: UsageStore,
  user: GateUser,
  ticket: string,
  now: Date = new Date(),
): Promise<void> {
  if (!UUID.test(ticket)) return;
  await store.remove(`${identPrefixUser(newYorkDay(now), user.id)}${ticket}`).catch(() => undefined);
}

/** Is this ticket one of this user's recent identifications? */
export async function checkTicket(
  store: UsageStore,
  user: GateUser,
  ticket: unknown,
  now: Date = new Date(),
): Promise<GateResult<{ ticket: string }>> {
  if (typeof ticket !== "string" || !UUID.test(ticket)) {
    return { ok: false, status: 403, error: MSG_TICKET };
  }
  const today = newYorkDay(now);
  const yesterday = newYorkDay(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  for (const day of [today, yesterday]) {
    const age = await store.ageMs(`${identPrefixUser(day, user.id)}${ticket}`);
    if (age !== null) {
      if (age <= IDENTIFY_LIMITS.ticketMaxAgeMs) return { ok: true, ticket };
      break;
    }
  }
  return { ok: false, status: 403, error: MSG_TICKET };
}

/** A listing-draft write that belongs to an existing identification. */
export async function reserveAdCall(
  store: UsageStore,
  ticket: string,
  newId: () => string = () => crypto.randomUUID(),
): Promise<GateResult> {
  const prefix = `ad/${ticket}/`;
  const path = `${prefix}${newId()}`;
  await store.add(path);
  try {
    const n = await store.count(prefix, IDENTIFY_LIMITS.adCallsPerTicket);
    if (n > IDENTIFY_LIMITS.adCallsPerTicket) {
      await store.remove(path);
      return { ok: false, status: 429, error: MSG_AD_LIMIT };
    }
  } catch (err) {
    await store.remove(path).catch(() => undefined);
    throw err;
  }
  return { ok: true };
}

/** Upload-review (moderation) checks: a generous per-user cap. */
export async function reserveReview(
  store: UsageStore,
  user: GateUser,
  now: Date = new Date(),
  newId: () => string = () => crypto.randomUUID(),
): Promise<GateResult> {
  if (user.moderator) return { ok: true };
  const prefix = `review/${newYorkDay(now)}/${user.id}/`;
  const path = `${prefix}${newId()}`;
  await store.add(path);
  try {
    const n = await store.count(prefix, IDENTIFY_LIMITS.reviewPerUserPerDay);
    if (n > IDENTIFY_LIMITS.reviewPerUserPerDay) {
      await store.remove(path);
      return { ok: false, status: 429, error: MSG_REVIEW_LIMIT };
    }
  } catch (err) {
    await store.remove(path).catch(() => undefined);
    throw err;
  }
  return { ok: true };
}

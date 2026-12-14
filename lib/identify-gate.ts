import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isModerator } from "./moderator";
import {
  checkTicket,
  releaseIdentification,
  reserveAdCall,
  reserveIdentification,
  reserveReview,
  type GateUser,
  type UsageStore,
} from "./identify-gate-core";

// Usage markers live in a private Vercel Blob store (BLOB_READ_WRITE_TOKEN).
// One tiny object per identification; counting = listing a prefix.
const blobStore: UsageStore = {
  async add(path) {
    const { put } = await import("@vercel/blob");
    await put(path, "1", {
      access: "private",
      contentType: "text/plain",
      addRandomSuffix: false,
      allowOverwrite: true,
      ttlDays: 3,
    });
  },
  async count(prefix, stopAfter) {
    const { list } = await import("@vercel/blob");
    let total = 0;
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, limit: 1000, cursor });
      total += page.blobs.length;
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor && total <= stopAfter);
    return total;
  },
  async remove(path) {
    const { del } = await import("@vercel/blob");
    await del(path);
  },
  async ageMs(path) {
    const { head, BlobNotFoundError } = await import("@vercel/blob");
    try {
      const meta = await head(path);
      return Date.now() - new Date(meta.uploadedAt).getTime();
    } catch (err) {
      if (err instanceof BlobNotFoundError) return null;
      throw err;
    }
  },
};

export type AuthResult =
  | { ok: true; user: GateUser }
  | { ok: false; status: 401 | 503; error: string };

/** Verify the caller's Supabase session token on the server. */
export async function authenticate(request: Request): Promise<AuthResult> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) return { ok: false, status: 401, error: "Sign in to identify a part." };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  if (!url || !anon) {
    return { ok: false, status: 503, error: "Sign-in is not available right now. Please try again later." };
  }
  try {
    const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) {
      const status = (error as { status?: number } | null)?.status ?? 0;
      const retryable = error?.name === "AuthRetryableFetchError" || status === 0 || status >= 500;
      return retryable && error
        ? { ok: false, status: 503, error: "Sign-in is not available right now. Please try again later." }
        : { ok: false, status: 401, error: "Sign in to identify a part." };
    }
    return {
      ok: true,
      user: { id: data.user.id, moderator: isModerator({ email: data.user.email ?? undefined }) },
    };
  } catch {
    return { ok: false, status: 503, error: "Sign-in is not available right now. Please try again later." };
  }
}

const UNAVAILABLE = "Identify is temporarily unavailable. Please try again later.";

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

/** Run a gate step; if the store is unreachable, fail closed with a 503. */
async function guarded<T extends { ok: boolean }>(
  step: () => Promise<T>,
): Promise<T | { ok: false; status: 503; error: string }> {
  try {
    return await step();
  } catch (err) {
    console.error("identify-gate store error", err instanceof Error ? err.message : err);
    return { ok: false, status: 503, error: UNAVAILABLE };
  }
}

/** Sign-in check + one identification reserved. Returns a ticket on success. */
export async function beginIdentification(request: Request) {
  const auth = await authenticate(request);
  if (!auth.ok) return { response: fail(auth.status, auth.error) } as const;
  const reserved = await guarded(() => reserveIdentification(blobStore, auth.user));
  if (!reserved.ok) return { response: fail(reserved.status, reserved.error) } as const;
  return { user: auth.user, ticket: (reserved as { ticket: string }).ticket } as const;
}

export function refundIdentification(user: GateUser, ticket: string) {
  return releaseIdentification(blobStore, user, ticket);
}

/** Listing draft that follows an identification: needs sign-in + a live ticket. */
export async function beginListingDraft(request: Request, ticket: unknown) {
  const auth = await authenticate(request);
  if (!auth.ok) return { response: fail(auth.status, auth.error) } as const;
  const valid = await guarded(() => checkTicket(blobStore, auth.user, ticket));
  if (!valid.ok) return { response: fail(valid.status, valid.error) } as const;
  const allowed = await guarded(() => reserveAdCall(blobStore, (valid as { ticket: string }).ticket));
  if (!allowed.ok) return { response: fail(allowed.status, allowed.error) } as const;
  return { user: auth.user } as const;
}

export async function beginReview(request: Request) {
  const auth = await authenticate(request);
  if (!auth.ok) return { response: fail(auth.status, auth.error) } as const;
  const allowed = await guarded(() => reserveReview(blobStore, auth.user));
  if (!allowed.ok) return { response: fail(allowed.status, allowed.error) } as const;
  return { user: auth.user } as const;
}

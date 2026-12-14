import type { GeneratedAd, Identification } from "@/lib/types";
import { supabase } from "@/lib/supabaseClient";

/** Headers for the AI routes: JSON plus the signed-in user's session token. */
export async function aiHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    // No session available: the server will answer 401 with a friendly message.
  }
  return headers;
}

// Ticket from the latest identification; listing drafts ride on it.
let currentTicket: string | null = null;

export async function identifyPart(
  imageDataUrl: string,
): Promise<{ ok: true; identification: Identification } | { ok: false; error: string }> {
  const res = await fetch("/api/identify", {
    method: "POST",
    headers: await aiHeaders(),
    body: JSON.stringify({ imageDataUrl }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    identification?: Identification;
    ticket?: string;
    error?: string;
  };
  if (!res.ok || !data.identification) {
    return { ok: false, error: data.error || "Identify failed" };
  }
  currentTicket = data.ticket ?? null;
  return { ok: true, identification: data.identification };
}

export async function generateAd(payload: {
  identification: Identification;
  notes: string;
  edits?: {
    name?: string;
    category?: Identification["category"];
    raceSurface?: Identification["raceSurface"];
    fitment?: string;
    condition?: Identification["conditionGuess"];
    price?: number;
  };
}): Promise<{ ok: true; ad: GeneratedAd } | { ok: false; error: string }> {
  const res = await fetch("/api/generate-ad", {
    method: "POST",
    headers: await aiHeaders(),
    body: JSON.stringify({ ...payload, ticket: currentTicket }),
  });
  const data = (await res.json().catch(() => ({}))) as { ad?: GeneratedAd; error?: string };
  if (!res.ok || !data.ad) {
    return { ok: false, error: data.error || "Could not write the listing" };
  }
  return { ok: true, ad: data.ad };
}

export async function reviewUpload(payload: {
  imageDataUrl?: string;
  text?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await fetch("/api/agent/review", {
    method: "POST",
    headers: await aiHeaders(),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { allowed?: boolean; reason?: string; error?: string };
  if (!res.ok) return { ok: false, error: data.error || "Upload review failed. Nothing was posted." };
  if (!data.allowed) return { ok: false, error: data.reason || "This upload is not allowed on the board." };
  return { ok: true };
}

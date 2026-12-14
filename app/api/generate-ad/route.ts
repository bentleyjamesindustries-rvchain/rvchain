import { NextResponse } from "next/server";
import { runGenerateAd } from "@/lib/identify-engine";
import { beginListingDraft } from "@/lib/identify-gate";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    // Needs a signed-in user and the ticket from a recent identification, so a
    // listing draft is part of that identification and never a free-standing call.
    const gate = await beginListingDraft(request, (body as { ticket?: unknown })?.ticket);
    if ("response" in gate) return gate.response;

    const result = await runGenerateAd(body);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    return NextResponse.json({ ad: result.ad });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not write the listing";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

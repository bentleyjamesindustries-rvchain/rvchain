import { NextResponse } from "next/server";
import { runIdentifyPart } from "@/lib/identify-engine";
import { beginIdentification, refundIdentification } from "@/lib/identify-gate";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  // Signed-in only, with a daily limit. One identification covers the photo ID
  // plus its automatic listing draft (see /api/generate-ad).
  const gate = await beginIdentification(request);
  if ("response" in gate) return gate.response;

  try {
    const body = await request.json();
    const result = await runIdentifyPart(body);
    if (!result.ok) {
      await refundIdentification(gate.user, gate.ticket);
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    return NextResponse.json({ identification: result.identification, ticket: gate.ticket });
  } catch (err) {
    await refundIdentification(gate.user, gate.ticket);
    const message = err instanceof Error ? err.message : "Identify failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

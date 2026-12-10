import { NextResponse, type NextRequest } from "next/server";
import { getLiveDisplayPayload } from "@/lib/live-display/data";

export async function GET(request: NextRequest) {
  const tournamentId = request.nextUrl.searchParams.get("tournament") ?? undefined;
  const payload = await getLiveDisplayPayload(tournamentId);
  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "no-store, max-age=0",
    },
  });
}

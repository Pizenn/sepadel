import Link from "next/link";
import { connection } from "next/server";
import { PageHeading } from "@/components/app-shell";
import { getLiveDisplayPayload } from "@/lib/live-display/data";
import { LiveDisplayBoard } from "@/components/live-display-board";

export const instant = false;

export default async function LiveDisplayPage({
  searchParams,
}: {
  searchParams: Promise<{ tournament?: string; screen?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const payload = await getLiveDisplayPayload(params.tournament);
  const displayMode = params.screen === "1";

  return (
    <main className={displayMode ? "live-display-screen-shell" : "live-display-shell"}>
      {!displayMode && <>
        <Link className="live-display-back" href="/dashboard">
          {"←"} Back to Dashboard
        </Link>
        <PageHeading
          eyebrow="VENUE VIDEOTRON"
          title="Live Display"
          description="Multi-court live scoreboard for venue videotron and spectator screens (realtime sync)."
        />
      </>}
      <LiveDisplayBoard initialPayload={payload} displayMode={displayMode} hasRequestedTournament={Boolean(params.tournament)} />
    </main>
  );
}

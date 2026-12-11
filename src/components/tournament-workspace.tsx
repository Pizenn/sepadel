import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import type { TournamentRecord } from "@/lib/auth/tournaments";
import { TournamentWorkspaceTabs } from "@/components/tournament-workspace-tabs";

const sections = [
  ["overview", "Overview"],
  ["players", "Players"],
  ["teams", "Teams"],
  ["matches", "Matches"],
  ["courts", "Courts"],
  ["referees", "Referees"],
  ["standings-bracket", "Standings / Bracket"],
] as const;

export function TournamentWorkspace({ tournament, children }: { tournament: TournamentRecord; children: ReactNode }) {
  const base = `/tournaments/${tournament.id}`;
  return <>
    <Link className="back-link" href="/tournaments">← Back to tournaments</Link>
    <header className="workspace-heading"><div><span className="section-overline">TOURNAMENT WORKSPACE · {tournament.status.replaceAll("_", " ").toUpperCase()}</span><h1>{tournament.name}</h1><p>{[tournament.location, tournament.start_date ? new Date(`${tournament.start_date}T12:00:00Z`).toLocaleDateString("id-ID", { dateStyle: "long", timeZone: "UTC" }) : null].filter(Boolean).join(" · ") || "Tanggal dan lokasi belum ditentukan"}</p></div><span className="workspace-slug">/{tournament.slug}</span></header>
    <Suspense fallback={<nav className="tournament-tabs" aria-label="Tournament workspace" />}>
      <TournamentWorkspaceTabs base={base} sections={sections} />
    </Suspense>
    <section className="workspace-content">{children}</section>
  </>;
}

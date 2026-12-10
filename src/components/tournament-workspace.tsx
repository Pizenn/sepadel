import Link from "next/link";
import type { ReactNode } from "react";
import type { TournamentRecord } from "@/lib/auth/tournaments";

const sections = [
  ["overview", "Overview"],
  ["players", "Players"],
  ["teams", "Teams"],
  ["matches", "Matches"],
  ["courts", "Courts"],
  ["referees", "Referees"],
  ["standings-bracket", "Standings / Bracket"],
] as const;

export function TournamentWorkspace({ tournament, active, children }: { tournament: TournamentRecord; active: (typeof sections)[number][0]; children: ReactNode }) {
  const base = `/tournaments/${tournament.id}`;
  return <>
    <Link className="back-link" href="/tournaments">← Back to tournaments</Link>
    <header className="workspace-heading"><div><span className="section-overline">TOURNAMENT WORKSPACE · {tournament.status.replaceAll("_", " ").toUpperCase()}</span><h1>{tournament.name}</h1><p>{[tournament.location, tournament.start_date ? new Date(`${tournament.start_date}T12:00:00Z`).toLocaleDateString("id-ID", { dateStyle: "long", timeZone: "UTC" }) : null].filter(Boolean).join(" · ") || "Tanggal dan lokasi belum ditentukan"}</p></div><span className="workspace-slug">/{tournament.slug}</span></header>
    <nav className="tournament-tabs" aria-label="Tournament workspace">{sections.map(([key, label]) => <Link key={key} href={key === "overview" ? base : `${base}/${key}`} aria-current={active === key ? "page" : undefined} className={active === key ? "active" : ""}>{label}</Link>)}</nav>
    <section className="workspace-content">{children}</section>
  </>;
}

"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";

type Section = readonly [string, string];

export function TournamentWorkspaceTabs({
  base,
  sections,
}: {
  base: string;
  sections: readonly Section[];
}) {
  const active = useSelectedLayoutSegment() ?? "overview";

  return (
    <nav className="tournament-tabs" aria-label="Tournament workspace">
      {sections.map(([key, label]) => (
        <Link
          key={key}
          href={key === "overview" ? base : `${base}/${key}`}
          // Keep the shared route shell warm without starting a full server
          // render for every tournament section before the user opens it.
          prefetch="auto"
          aria-current={active === key ? "page" : undefined}
          className={active === key ? "active" : ""}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

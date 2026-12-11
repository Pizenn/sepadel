import type { ReactNode } from "react";
import { TournamentWorkspace } from "@/components/tournament-workspace";
import { getTournamentAccess } from "@/lib/auth/tournaments";

export const instant = false;

export default async function TournamentLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { tournament } = await getTournamentAccess(id);

  return <TournamentWorkspace tournament={tournament}>{children}</TournamentWorkspace>;
}

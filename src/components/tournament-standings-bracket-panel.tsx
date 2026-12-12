"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { GroupStageStandings, type GroupStageStandingGroup } from "@/components/group-stage-standings";
import { TournamentBracketTree } from "@/components/tournament-bracket-tree";
import { resetKnockoutSimulationAction } from "@/app/actions/matches";
import type { BracketNodeMatch } from "@/lib/padel/bracket";

export type MatchHistoryEntry = {
  id: string;
  number: number | null;
  category: string;
  round: string;
  teamA: string;
  teamB: string;
  winner: string;
  score: string;
  court: string;
};

export function TournamentStandingsBracketPanel({
  tournamentId, groups, bracketMatches, history, canManage, title,
  scheduleCourts, scheduleReferees,
  knockoutTools,
}: {
  tournamentId: string;
  groups: GroupStageStandingGroup[];
  bracketMatches: BracketNodeMatch[];
  history: MatchHistoryEntry[];
  canManage: boolean;
  title: string;
  scheduleCourts: { id: string; name: string }[];
  scheduleReferees: { id: string; name: string }[];
  knockoutTools?: ReactNode;
}) {
  const [stage, setStage] = useState<"knockout" | "group">("knockout");
  const [historyOpen, setHistoryOpen] = useState(false);

  return (
    <section className="standings-bracket-panel">
      <div className="standings-stage-toolbar">
        <div className="standings-stage-tabs" role="tablist" aria-label="Tampilan klasemen dan bracket">
          <button type="button" role="tab" aria-selected={stage === "knockout"} className={stage === "knockout" ? "active" : ""} onClick={() => setStage("knockout")}>Knockout Stage</button>
          <button type="button" role="tab" aria-selected={stage === "group"} className={stage === "group" ? "active" : ""} onClick={() => setStage("group")}>Group Stage</button>
        </div>
        <button type="button" className="match-history-open" onClick={() => setHistoryOpen(true)}>Riwayat pertandingan <span>{history.length}</span></button>
      </div>

      {stage === "knockout" ? (
        <>
          {knockoutTools}
          {canManage && bracketMatches.length > 0 && (
            <form action={resetKnockoutSimulationAction} className="knockout-reset-form" onSubmit={(event) => {
              if (!window.confirm("Reset hasil simulasi knockout? Skor dan pemenang knockout akan dikosongkan, peserta awal serta jadwal tetap disimpan.")) event.preventDefault();
            }}>
              <input type="hidden" name="tournament_id" value={tournamentId} />
              <span>Reset hasil simulasi knockout ke skor 0–0.</span>
              <button type="submit">Reset simulasi</button>
            </form>
          )}
          <TournamentBracketTree
            matches={bracketMatches}
            title={title}
            subtitle="Pemenang otomatis maju. Pertandingan berikutnya aktif setelah kedua tim ditentukan."
            canManageDisplay={canManage}
            tournamentId={tournamentId}
            scheduleCourts={scheduleCourts}
            scheduleReferees={scheduleReferees}
          />
        </>
      ) : groups.length ? (
        <GroupStageStandings tournamentId={tournamentId} groups={groups} canEdit={canManage} />
      ) : (
        <div className="bracket-empty-box"><b>Belum ada data group stage</b><p>Standings grup akan muncul setelah tim dan pertandingan grup tersedia.</p></div>
      )}

      {historyOpen && (
        <div className="match-history-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setHistoryOpen(false); }}>
          <section className="match-history-modal" role="dialog" aria-modal="true" aria-labelledby="match-history-title">
            <header><div><span className="section-overline">HASIL TURNAMEN</span><h3 id="match-history-title">Riwayat pertandingan</h3></div><button type="button" aria-label="Tutup riwayat" onClick={() => setHistoryOpen(false)}>×</button></header>
            {history.length ? <div className="match-history-list">{history.map((item) => (
              <article key={item.id}>
                <div><b>Match #{item.number ?? "—"} · {item.round}</b><small>{item.category} · {item.court}</small></div>
                <div className="match-history-score"><span>{item.teamA}</span><b>{item.score}</b><span>{item.teamB}</span></div>
                <strong>🏆 {item.winner}</strong>
              </article>
            ))}</div> : <div className="match-history-empty">Belum ada pertandingan selesai.</div>}
          </section>
        </div>
      )}
    </section>
  );
}

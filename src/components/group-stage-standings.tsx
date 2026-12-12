"use client";

import { type FormEvent, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateGroupStageResultAction } from "@/app/actions/matches";
import type { MatchScoreState, StandingRow } from "@/lib/padel/scoring";

export type GroupStageStandingGroup = {
  category: string;
  groupName: string;
  standings: StandingRow[];
  matches: {
    id: string;
    matchNumber: number | null;
    status: string;
    teamA: string;
    teamB: string;
    score: MatchScoreState | null;
  }[];
};

const categoryLabels: Record<string, string> = {
  lower_bronze_mens: "Lower Bronze Men's",
  lower_bronze_womens: "Lower Bronze Women's",
  mixta_mens: "Mixta Men's",
  mixta_womens: "Mixta Women's",
  men_open: "Men's Open",
  women_open: "Women's Open",
  mixed_open: "Mixed Open",
  men_35_plus: "Men's 35+",
  women_35_plus: "Women's 35+",
  mixed_35_plus: "Mixed 35+",
};

function smallPoints(score: MatchScoreState | null, side: "a" | "b") {
  if (!score) return 0;
  if (score.manualPoints) return score.manualPoints[side];
  const teamSide = side === "a" ? "A" : "B";
  return (score.pointHistory ?? []).filter((entry) => entry.pointWinner === teamSide).length;
}

function MatchResultEditor({
  tournamentId,
  match,
  canEdit,
}: {
  tournamentId: string;
  match: GroupStageStandingGroup["matches"][number];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const setsToWin = match.score?.setsToWin === 1 ? 1 : 2;
  const maxSets = setsToWin * 2 - 1;
  const isCompleted = match.status === "completed";

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await updateGroupStageResultAction(formData);
      setMessage(result.message);
      if (result.ok) router.refresh();
    });
  }

  return (
    <details className="group-match-result">
      <summary>
        <span>Match #{match.matchNumber ?? "–"} · {match.teamA} vs {match.teamB}</span>
        <b>{match.score?.manualSkipped ? "Dilewati · 0–0" : isCompleted ? "Selesai" : match.status === "cancelled" ? "Dibatalkan" : "Belum selesai"}</b>
      </summary>
      {match.score?.sets.length ? (
        <p className="group-match-score">Set: {match.score.sets.map((set) => `${set.a}–${set.b}`).join(" · ")} · Poin kecil {smallPoints(match.score, "a")}–{smallPoints(match.score, "b")}</p>
      ) : <p className="group-match-score">{match.score?.manualSkipped ? "Match dilewati tanpa skor; hasil dapat dilengkapi nanti." : "Belum ada skor tercatat."}</p>}
      {canEdit && (match.status !== "cancelled" || match.score?.manualSkipped) && (
        <form className="group-result-form" onSubmit={save}>
          <input type="hidden" name="tournament_id" value={tournamentId} />
          <input type="hidden" name="match_id" value={match.id} />
          <div className="group-result-set-fields">
            {Array.from({ length: maxSets }, (_, index) => {
              const set = match.score?.sets[index];
              return (
                <fieldset key={index}>
                  <legend>Set {index + 1}</legend>
                  <label>{match.teamA}<input name={`set_${index + 1}_a`} type="number" min="0" max="99" defaultValue={set?.a ?? ""} required={index === 0} disabled={pending} /></label>
                  <span>–</span>
                  <label>{match.teamB}<input name={`set_${index + 1}_b`} type="number" min="0" max="99" defaultValue={set?.b ?? ""} required={index === 0} disabled={pending} /></label>
                </fieldset>
              );
            })}
          </div>
          <div className="group-result-points">
            <label>Poin kecil {match.teamA}<input name="manual_points_a" type="number" min="0" max="999" defaultValue={smallPoints(match.score, "a")} required disabled={pending} /></label>
            <label>Poin kecil {match.teamB}<input name="manual_points_b" type="number" min="0" max="999" defaultValue={smallPoints(match.score, "b")} required disabled={pending} /></label>
          </div>
          <div className="group-result-actions">
            <small>Skor set menentukan pemenang dan klasemen. Koreksi ini akan menandai match selesai.</small>
            <button type="submit" disabled={pending}>{pending ? "Menyimpan…" : "Simpan koreksi"}</button>
          </div>
          {message && <p className={message.startsWith("Hasil diperbarui") ? "group-result-success" : "group-result-error"} role="status">{message}</p>}
        </form>
      )}
    </details>
  );
}

export function GroupStageStandings({
  tournamentId,
  groups,
  canEdit,
}: {
  tournamentId: string;
  groups: GroupStageStandingGroup[];
  canEdit: boolean;
}) {
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [groupFilter, setGroupFilter] = useState("all");
  const categories = useMemo(() => [...new Set(groups.map((group) => group.category))].sort(), [groups]);
  const availableGroups = useMemo(() => [...new Set(groups
    .filter((group) => categoryFilter === "all" || group.category === categoryFilter)
    .map((group) => group.groupName))].sort(), [categoryFilter, groups]);
  const visibleGroups = groups.filter((group) => (categoryFilter === "all" || group.category === categoryFilter)
    && (groupFilter === "all" || group.groupName === groupFilter));

  return (
    <section className="group-standings-section">
      <h3>Klasemen Group Stage</h3>
      <p>Urutan mengikuti persentase kemenangan, head-to-head untuk dua peserta seri, lalu selisih game dan poin kecil.</p>
      <div className="group-standings-filters">
        <label>
          <span>Kategori</span>
          <select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setGroupFilter("all"); }}>
            <option value="all">Semua kategori</option>
            {categories.map((category) => <option key={category} value={category}>{categoryLabels[category] ?? (category === "__uncategorized__" ? "Tanpa kategori" : category)}</option>)}
          </select>
        </label>
        <label>
          <span>Grup</span>
          <select value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}>
            <option value="all">Semua grup</option>
            {availableGroups.map((groupName) => <option key={groupName} value={groupName}>Grup {groupName}</option>)}
          </select>
        </label>
        <small>{visibleGroups.length} grup ditampilkan</small>
      </div>
      <div className="group-standings-grid">
        {visibleGroups.map((group) => (
          <article className="group-standings-card" key={`${group.category}:${group.groupName}`}>
            <header><b>{categoryLabels[group.category] ?? group.category} · Grup {group.groupName}</b></header>
            <table><thead><tr><th>#</th><th>Tim</th><th>W-L</th><th>Win %</th><th>Game ±</th><th>Poin ±</th></tr></thead>
              <tbody>{group.standings.map((row, index) => <tr key={row.teamId}><td>{index + 1}</td><td>{row.teamName}</td><td>{row.won}-{row.lost}</td><td>{row.played ? `${Math.round((row.won / row.played) * 100)}%` : "—"}</td><td>{row.gamesWon - row.gamesLost > 0 ? "+" : ""}{row.gamesWon - row.gamesLost}</td><td>{row.smallPointsWon - row.smallPointsLost > 0 ? "+" : ""}{row.smallPointsWon - row.smallPointsLost}</td></tr>)}</tbody>
            </table>
            <div className="group-match-results">
              <h4>Hasil pertandingan · {group.matches.filter((match) => match.status === "completed").length}/{group.matches.length} selesai</h4>
              {group.matches.length ? group.matches.map((match) => <MatchResultEditor key={match.id} tournamentId={tournamentId} match={match} canEdit={canEdit} />) : <p>Belum ada match di grup ini.</p>}
            </div>
          </article>
        ))}
      </div>
      {visibleGroups.length === 0 && <p className="group-standings-empty">Tidak ada data grup untuk filter ini.</p>}
    </section>
  );
}

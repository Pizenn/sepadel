"use client";

import { useActionState, useMemo, useState } from "react";
import { saveTournamentScoringRuleAction } from "@/app/actions/matches";
import { applyScoringRuleOverrides, matchStageLabel, type MatchStage } from "@/lib/padel/categories";

const stages: MatchStage[] = ["group", "round_of_16", "quarterfinal", "semifinal", "third_place", "final"];
const initialState = { success: "", error: "", savedAt: 0 };

export type SavedTournamentScoringRule = { category: string; stage: MatchStage; config: unknown };

export function TournamentScoringRulesForm({
  tournamentId,
  categories,
  savedRules,
}: {
  tournamentId: string;
  categories: { id: string; label: string }[];
  savedRules: SavedTournamentScoringRule[];
}) {
  const [category, setCategory] = useState(categories[0]?.id ?? "");
  const [stage, setStage] = useState<MatchStage>("group");
  const [state, formAction, pending] = useActionState(saveTournamentScoringRuleAction, initialState);
  const settings = useMemo(() => {
    const saved = savedRules.find((item) => item.category === category && item.stage === stage);
    return applyScoringRuleOverrides(category, stage, saved?.config);
  }, [category, savedRules, stage]);

  return (
    <section className="tournament-scoring-rules">
      <header>
        <div><span className="section-overline">ATURAN PERTANDINGAN</span><h3>Pengaturan skor per babak</h3>
          <p>Pilih kategori dan babak, lalu simpan format, target game, mode poin, dan aturan tie-break.</p></div>
      </header>
      <form action={formAction} key={`${category}:${stage}:${state.savedAt}`}>
        <input type="hidden" name="tournament_id" value={tournamentId} />
        <div className="scoring-rule-grid">
          <label><span>Kategori</span><select name="category" value={category} onChange={(event) => setCategory(event.target.value)} disabled={pending}>
            {categories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select></label>
          <label><span>Babak</span><select name="stage" value={stage} onChange={(event) => setStage(event.target.value as MatchStage)} disabled={pending}>
            {stages.map((item) => <option key={item} value={item}>{matchStageLabel(item)}</option>)}
          </select></label>
          <label><span>Mode poin game</span><select name="scoring_mode" defaultValue={settings.scoringMode} disabled={pending}>
            <option value="golden_point">Golden Point (No-Ad, 15–30–40)</option><option value="advantage">Advantage (Deuce, 15–30–40)</option><option value="first_to_points">First to points (angka langsung)</option>
          </select></label>
          <label><span>Target poin game</span><div className="scoring-rule-input"><input name="game_point_target" type="number" min="1" max="50" defaultValue={settings.gamePointTarget} disabled={pending} /><small>poin</small></div></label>
          <label className="scoring-rule-check"><input name="game_point_win_by_two" type="checkbox" defaultChecked={settings.gamePointWinByTwo} disabled={pending} /><span>Menang game dengan selisih 2 poin</span></label>
          <label><span>Format pertandingan</span><select name="sets_to_win" defaultValue={String(settings.setsToWin)} disabled={pending}>
            <option value="1">1 set</option><option value="2">Best of 3 sets</option>
          </select></label>
          <label><span>First to game</span><div className="scoring-rule-input"><input name="target_games" type="number" min="1" max="20" defaultValue={settings.targetGames} disabled={pending} /><small>games</small></div></label>
          <label className="scoring-rule-check"><input name="tie_break_enabled" type="checkbox" defaultChecked={settings.tieBreakAt !== null} disabled={pending} /><span>Aktifkan tie-break set</span></label>
          <label><span>Mulai tie-break saat seri</span><div className="scoring-rule-input"><input name="tie_break_at" type="number" min="1" max="20" defaultValue={settings.tieBreakAt ?? settings.targetGames} disabled={pending} /><small>game per tim</small></div></label>
          <label><span>Target poin tie-break</span><div className="scoring-rule-input"><input name="tie_break_points" type="number" min="1" max="50" defaultValue={settings.tieBreakPoints} disabled={pending} /><small>poin, selisih 2</small></div></label>
          <label className="scoring-rule-check"><input name="super_tie_break_enabled" type="checkbox" defaultChecked={settings.decidingMatchTieBreak} disabled={pending} /><span>Set penentuan memakai Super Tie-Break</span></label>
          <label><span>Target Super Tie-Break</span><div className="scoring-rule-input"><input name="super_tie_break_points" type="number" min="1" max="100" defaultValue={settings.decidingMatchTieBreakPoints} disabled={pending} /><small>poin, selisih 2</small></div></label>
        </div>
        <div className="scoring-rule-footer">
          <p>Aturan baru diterapkan ke match terjadwal yang belum dimainkan. Match live dan selesai mempertahankan aturan saat dimainkan.</p>
          <button type="submit" className="primary-button" disabled={pending}>{pending ? "Menyimpan aturan…" : "Simpan aturan babak"}</button>
        </div>
        {state.error && <p className="inline-feedback error" role="alert">{state.error}</p>}
        {state.success && <p className="inline-feedback success" role="status">{state.success}</p>}
      </form>
    </section>
  );
}

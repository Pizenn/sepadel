"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { generateGroupStageAction, generateKnockoutBracketAction } from "@/app/actions/matches";
import type { ActionFeedback } from "@/app/actions/tournaments";
import { TOURNAMENT_CATEGORIES } from "@/lib/padel/categories";

type BracketEntrant = { id: string; team_name: string; category: string | null; group_name?: string | null };
export type BracketCourtOption = { id: string; court_number: number; court_name: string; referee_name: string };

const categoryLabels: Record<string, string> = {
  lower_bronze_mens: "Lower Bronze Men's",
  lower_bronze_womens: "Lower Bronze Women's",
  mixta_mens: "Mixta Men's · Silver x Bronze Men's",
  mixta_womens: "Mixta Women's · Silver x Bronze Women's",
  men_open: "Men's Open",
  women_open: "Women's Open",
  mixed_open: "Mixed Open",
  men_35_plus: "Men's 35+",
  women_35_plus: "Women's 35+",
  mixed_35_plus: "Mixed 35+",
};

export function BracketGeneratorForm({ tournamentId, teams, courts }: { tournamentId: string; teams: BracketEntrant[]; courts: BracketCourtOption[] }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState(teams[0]?.category ?? "__uncategorized__");
  const [stageMode, setStageMode] = useState<"group" | "knockout">("group");
  const [participantSource, setParticipantSource] = useState<"registered" | "group_qualifiers" | "manual_round_of_16">("registered");
  const [manualTeamIds, setManualTeamIds] = useState<string[]>(Array(16).fill(""));
  const [firstMatchAt, setFirstMatchAt] = useState("");
  const [timezoneOffset, setTimezoneOffset] = useState(0);
  const [feedback, setFeedback] = useState<ActionFeedback>({});
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const categories = useMemo(() => [...new Set(teams.map((team) => team.category ?? "__uncategorized__"))], [teams]);
  const entrants = teams.filter((team) => (team.category ?? "__uncategorized__") === category);
  const groupedEntrants = entrants.filter((team) => Boolean(team.group_name));
  const qualifierGroupCount = new Set(groupedEntrants.map((team) => team.group_name)).size;
  const manualSelectionIsComplete = manualTeamIds.every(Boolean) && new Set(manualTeamIds).size === 16;
  const effectiveEntrantCount = stageMode === "knockout"
    ? participantSource === "group_qualifiers" ? qualifierGroupCount * 2
      : participantSource === "manual_round_of_16" ? manualTeamIds.filter(Boolean).length
        : entrants.length
    : entrants.length;
  const bracketSize = effectiveEntrantCount < 2 ? 0 : 2 ** Math.ceil(Math.log2(effectiveEntrantCount));
  const matchCount = bracketSize > 0 ? bracketSize - 1 : 0;
  const byes = Math.max(0, bracketSize - effectiveEntrantCount);
  const categoryPreset = TOURNAMENT_CATEGORIES.find((item) => item.id === category);
  const estimatedGroups = categoryPreset ? Math.min(categoryPreset.groups, Math.ceil(entrants.length / categoryPreset.teamsPerGroup)) : 0;

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setTimezoneOffset(new Date().getTimezoneOffset());
      const start = new Date();
      start.setMinutes(0, 0, 0);
      start.setHours(start.getHours() + 1);
      const localValue = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}T${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`;
      setFirstMatchAt(localValue);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  function handleSubmit(formData: FormData) {
    startTransition(async () => {
      const result = stageMode === "group"
        ? await generateGroupStageAction({}, formData)
        : await generateKnockoutBracketAction({}, formData);
      setFeedback(result);
      if (result.success) {
        setOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <div className="bracket-generator-wrap">
      <div className="bracket-generator-bar">
        <div>
          <b>Generate Bracket Knockout</b>
          <p>Pilih kategori. Peserta dan ukuran bracket dihitung otomatis, lalu pemenang maju ke match berikutnya.</p>
        </div>
        <button type="button" className="primary-button" onClick={() => { setOpen((value) => !value); setFeedback({}); }}>
          {open ? "Tutup Form Bracket" : "⚡ Generate Bracket"}
        </button>
      </div>

      {feedback.success && <div className="notice tournament-flash" role="status"><span>✓</span><p>{feedback.success}</p></div>}

      {open && (
        <form action={handleSubmit} className="match-schedule-form">
          <input type="hidden" name="tournament_id" value={tournamentId} />
          <input type="hidden" name="category" value={category} />
          <input type="hidden" name="mode" value={stageMode} />
          <input type="hidden" name="participant_source" value={participantSource} />
          <input type="hidden" name="timezone_offset_minutes" value={timezoneOffset} />
          <div className="match-schedule-grid">
            <label>
              <span>Stage</span>
              <select value={stageMode} onChange={(event) => setStageMode(event.target.value as "group" | "knockout")} disabled={pending}>
                <option value="group">Group Stage · round-robin</option>
                <option value="knockout">Knockout Stage</option>
              </select>
            </label>
            {stageMode === "knockout" && (
              <label>
                <span>Sumber peserta</span>
                <select value={participantSource} onChange={(event) => setParticipantSource(event.target.value as "registered" | "group_qualifiers" | "manual_round_of_16")} disabled={pending}>
                  <option value="registered">Semua peserta terdaftar</option>
                  <option value="group_qualifiers">Juara dan runner-up grup</option>
                  <option value="manual_round_of_16">Susun manual · 16 besar</option>
                </select>
              </label>
            )}
            <label>
              <span>Kategori</span>
              <select value={category} onChange={(event) => { setCategory(event.target.value); setManualTeamIds(Array(16).fill("")); }} disabled={pending || categories.length === 0}>
                {categories.map((item) => <option key={item} value={item}>{item === "__uncategorized__" ? "Tanpa kategori" : categoryLabels[item] ?? item}</option>)}
              </select>
            </label>
            <div className="bracket-summary" aria-live="polite">
              <b>{effectiveEntrantCount} peserta {stageMode === "knockout" && participantSource === "group_qualifiers" ? "lolos" : ""}</b>
              <span>{stageMode === "group"
                ? `${estimatedGroups} grup · round-robin; knockout dibuka setelah seluruh match grup selesai`
                : participantSource === "manual_round_of_16"
                  ? `16 slot · 15 match · ${manualTeamIds.filter(Boolean).length}/16 tim dipilih`
                  : participantSource === "group_qualifiers"
                  ? `${qualifierGroupCount} grup × maksimal 2 tim teratas · ${bracketSize} slot · ${matchCount} match · ${byes} bye`
                : `${bracketSize} slot · ${matchCount} match · ${byes} bye`}</span>
            </div>
            <div className="bracket-summary">
              <b>Aturan resmi kategori</b>
              <span>Golden Point dan format set/tie-break ditentukan otomatis berdasarkan kategori serta babak.</span>
            </div>
            <label>
              <span>Waktu match pertama</span>
              <input type="datetime-local" name="first_match_at" value={firstMatchAt} onChange={(event) => setFirstMatchAt(event.target.value)} required disabled={pending} />
            </label>
            <label>
              <span>Jeda penjadwalan per ronde</span>
              <select name="match_interval_minutes" defaultValue="90" disabled={pending}>
                <option value="60">60 menit</option>
                <option value="90">90 menit</option>
                <option value="120">120 menit</option>
              </select>
            </label>
          </div>

          {stageMode === "knockout" && participantSource === "manual_round_of_16" ? (
            <div className="manual-bracket-seeds">
              <div className="bracket-qualifier-note" role="status">
                <b>Susunan manual babak 16 besar</b>
                <span>Pilih 16 tim sesuai kondisi lapangan. Tim yang dipilih tidak boleh ganda; pasangan slot 1–2 menjadi Match 1, slot 3–4 menjadi Match 2, dan seterusnya.</span>
              </div>
              <div className="manual-bracket-pairs">
                {Array.from({ length: 8 }, (_, pairIndex) => (
                  <fieldset key={pairIndex} className="manual-bracket-pair">
                    <legend>Match {pairIndex + 1} · 16 Besar</legend>
                    {[pairIndex * 2, pairIndex * 2 + 1].map((slotIndex) => (
                      <label key={slotIndex} className="manual-bracket-team-select">
                        <span>{slotIndex % 2 === 0 ? "Tim A" : "Tim B"}</span>
                        <select
                          name="participant_ids"
                          value={manualTeamIds[slotIndex]}
                          required
                          disabled={pending}
                          onChange={(event) => setManualTeamIds((current) => current.map((value, index) => index === slotIndex ? event.target.value : value))}
                        >
                          <option value="">Pilih tim</option>
                          {entrants.map((team) => <option key={team.id} value={team.id} disabled={manualTeamIds.includes(team.id) && manualTeamIds[slotIndex] !== team.id}>{team.team_name}</option>)}
                        </select>
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>
            </div>
          ) : !(stageMode === "knockout" && participantSource === "group_qualifiers") && entrants.map((team) => <input key={team.id} type="hidden" name="participant_ids" value={team.id} />)}
          {stageMode === "knockout" && participantSource === "group_qualifiers" ? (
            <div className="bracket-qualifier-note" role="status">
              <b>Peserta diambil dari klasemen grup</b>
              <span>Hanya juara dan runner-up dari setiap grup yang akan masuk bracket. Daftar tim kategori penuh tidak dikirim sebagai seed.</span>
            </div>
          ) : participantSource !== "manual_round_of_16" && entrants.length > 0 && (
            <div className="bracket-seeds-grid">
              {entrants.map((team, index) => (
                <div key={team.id} className="seed-slot-field"><span>Seed #{index + 1}</span><b>{team.team_name}</b></div>
              ))}
            </div>
          )}

          <div className="bracket-summary" role="status">
            <b>{courts.length} court siap dengan wasit</b>
            <span>{courts.map((court) => `${court.court_name} · ${court.referee_name}`).join(" · ") || "Aktifkan court dan tetapkan wasit terlebih dahulu"}</span>
          </div>

          {stageMode === "knockout" && <label className="replace-check">
            <input type="checkbox" name="replace_existing" value="true" disabled={pending} />
            <span>Ganti bracket knockout kategori ini yang sudah ada</span>
          </label>}

          <div className="match-schedule-actions">
            <button type="submit" className="primary-button" disabled={pending || effectiveEntrantCount < (stageMode === "group" ? 3 : 2) || courts.length === 0 || !firstMatchAt || (stageMode === "knockout" && participantSource === "group_qualifiers" && groupedEntrants.length !== entrants.length) || (stageMode === "knockout" && participantSource === "manual_round_of_16" && !manualSelectionIsComplete)}>
              {pending ? "Menyusun Jadwal…" : stageMode === "group" ? "✓ Buat Jadwal Group Stage" : participantSource === "manual_round_of_16" ? "✓ Buat Bracket 16 Besar Manual" : "✓ Buat Bracket Otomatis"}
            </button>
            {feedback.error && <span className="inline-feedback error">{feedback.error}</span>}
          </div>
        </form>
      )}
    </div>
  );
}

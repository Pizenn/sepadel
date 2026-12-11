"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { generateGroupStageAction, generateKnockoutBracketAction } from "@/app/actions/matches";
import type { ActionFeedback } from "@/app/actions/tournaments";
import { TOURNAMENT_CATEGORIES } from "@/lib/padel/categories";

type BracketEntrant = { id: string; team_name: string; category: string | null };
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
  const [participantSource, setParticipantSource] = useState<"registered" | "group_qualifiers">("registered");
  const [firstMatchAt, setFirstMatchAt] = useState("");
  const [timezoneOffset, setTimezoneOffset] = useState(0);
  const [feedback, setFeedback] = useState<ActionFeedback>({});
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const categories = useMemo(() => [...new Set(teams.map((team) => team.category ?? "__uncategorized__"))], [teams]);
  const entrants = teams.filter((team) => (team.category ?? "__uncategorized__") === category);
  const bracketSize = entrants.length < 2 ? 0 : 2 ** Math.ceil(Math.log2(entrants.length));
  const matchCount = bracketSize > 0 ? bracketSize - 1 : 0;
  const byes = Math.max(0, bracketSize - entrants.length);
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
                <select value={participantSource} onChange={(event) => setParticipantSource(event.target.value as "registered" | "group_qualifiers")} disabled={pending}>
                  <option value="registered">Semua peserta terdaftar</option>
                  <option value="group_qualifiers">Juara dan runner-up grup</option>
                </select>
              </label>
            )}
            <label>
              <span>Kategori</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)} disabled={pending || categories.length === 0}>
                {categories.map((item) => <option key={item} value={item}>{item === "__uncategorized__" ? "Tanpa kategori" : categoryLabels[item] ?? item}</option>)}
              </select>
            </label>
            <div className="bracket-summary" aria-live="polite">
              <b>{entrants.length} peserta</b>
              <span>{stageMode === "group"
                ? `${estimatedGroups} grup · round-robin; knockout dibuka setelah seluruh match grup selesai`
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

          {entrants.map((team) => <input key={team.id} type="hidden" name="participant_ids" value={team.id} />)}
          {entrants.length > 0 && (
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
            <button type="submit" className="primary-button" disabled={pending || entrants.length < (stageMode === "group" ? 3 : 2) || courts.length === 0 || !firstMatchAt}>
              {pending ? "Menyusun Jadwal…" : stageMode === "group" ? "✓ Buat Jadwal Group Stage" : "✓ Buat Bracket Otomatis"}
            </button>
            {feedback.error && <span className="inline-feedback error">{feedback.error}</span>}
          </div>
        </form>
      )}
    </div>
  );
}

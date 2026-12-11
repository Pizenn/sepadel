"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { generateKnockoutBracketAction } from "@/app/actions/matches";
import type { ActionFeedback } from "@/app/actions/tournaments";

type BracketEntrant = { id: string; team_name: string; category: string | null };
export type BracketCourtOption = { id: string; court_number: number; court_name: string; referee_name: string };

const categoryLabels: Record<string, string> = {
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
      const result = await generateKnockoutBracketAction({}, formData);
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
          <input type="hidden" name="timezone_offset_minutes" value={timezoneOffset} />
          <div className="match-schedule-grid">
            <label>
              <span>Kategori</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)} disabled={pending || categories.length === 0}>
                {categories.map((item) => <option key={item} value={item}>{item === "__uncategorized__" ? "Tanpa kategori" : categoryLabels[item] ?? item}</option>)}
              </select>
            </label>
            <div className="bracket-summary" aria-live="polite">
              <b>{entrants.length} peserta</b>
              <span>{bracketSize ? `${bracketSize} slot · ${matchCount} match · ${byes} bye` : "Tambahkan minimal 2 peserta dalam kategori ini"}</span>
            </div>
            <label>
              <span>Aturan Poin</span>
              <select name="scoring_mode" defaultValue="golden_point" disabled={pending}>
                <option value="golden_point">Golden Point (No-Ad)</option>
                <option value="advantage">Advantage (Deuce)</option>
              </select>
            </label>
            <label>
              <span>Format Set</span>
              <select name="sets_to_win" defaultValue="2" disabled={pending}>
                <option value="2">Best of 3 Sets</option>
                <option value="1">1 Set (Pro Set)</option>
              </select>
            </label>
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

          <label className="replace-check">
            <input type="checkbox" name="replace_existing" value="true" disabled={pending} />
            <span>Ganti bracket knockout kategori ini yang sudah ada</span>
          </label>

          <div className="match-schedule-actions">
            <button type="submit" className="primary-button" disabled={pending || entrants.length < 2 || courts.length === 0 || !firstMatchAt}>
              {pending ? "Menyusun Bracket…" : "✓ Buat Bracket Otomatis"}
            </button>
            {feedback.error && <span className="inline-feedback error">{feedback.error}</span>}
          </div>
        </form>
      )}
    </div>
  );
}

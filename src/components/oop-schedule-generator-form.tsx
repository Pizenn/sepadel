"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { generateOopMatchesAction, type ActionFeedback } from "@/app/actions/tournaments";
import { prepareOopCsv, validateOopSchedule } from "@/lib/oop/csv";

const initialFeedback: ActionFeedback = {};
const MAX_FILE_SIZE = 1_000_000;

export function OopScheduleGeneratorForm({ tournamentId }: { tournamentId: string }) {
  const [state, formAction, pending] = useActionState(generateOopMatchesAction, initialFeedback);
  const [csvText, setCsvText] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const preview = useMemo(() => csvText ? prepareOopCsv(csvText) : null, [csvText]);
  const scheduleErrors = useMemo(() => preview ? validateOopSchedule(preview.matches) : [], [preview]);
  const courtCounts = useMemo(() => {
    if (!preview) return [];
    const counts = new Map<number, number>();
    for (const match of preview.matches) counts.set(match.courtNumber, (counts.get(match.courtNumber) ?? 0) + 1);
    return [...counts.entries()].sort(([a], [b]) => a - b);
  }, [preview]);

  useEffect(() => {
    if (state.savedAt) router.refresh();
  }, [state.savedAt, router]);

  async function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setFileError("");
    setCsvText("");
    setFileName("");
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) {
      setFileError("Ukuran file maksimal 1 MB.");
      event.target.value = "";
      return;
    }
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setFileError("Pilih file .csv Order of Play yang sama dengan file peserta.");
      event.target.value = "";
      return;
    }
    try {
      const content = await file.text();
      setCsvText(content);
      setFileName(file.name);
    } catch {
      setFileError("File tidak dapat dibaca. Simpan ulang sebagai CSV UTF-8 lalu coba kembali.");
    }
  }

  return (
    <section className="oop-generator-card" aria-labelledby="oop-generator-title">
      <div className="oop-generator-heading">
        <div>
          <span className="section-overline">ORDER OF PLAY</span>
          <h3 id="oop-generator-title">Generate jadwal pertandingan</h3>
          <p>Unggah CSV OOP untuk membuat match sesuai court dan urutan pada file.</p>
        </div>
      </div>
      <form action={formAction} className="oop-generator-form">
        <input type="hidden" name="tournament_id" value={tournamentId} />
        <input type="hidden" name="csv_data" value={csvText} />
        <label className="oop-file-field">
          <span>File Order of Play (.csv)</span>
          <input ref={fileInput} type="file" accept=".csv,text/csv" onChange={onFileChange} disabled={pending} />
        </label>
        {fileName && <p className="oop-file-name">File dipilih: <b>{fileName}</b></p>}
        {fileError && <p className="inline-feedback error" role="alert">{fileError}</p>}
        {preview && (
          <div className="oop-generator-preview" aria-live="polite">
            <div className="oop-generator-stats">
              <b>{preview.matches.length} pertandingan</b>
              <span>{courtCounts.map(([court, count]) => `Court ${court}: ${count}`).join(" · ")}</span>
            </div>
            <p className="oop-generator-categories">{preview.categoryCounts.map((item) => `${item.label}: ${item.matches} match`).join(" / ")}</p>
            {preview.errors.length > 0 || scheduleErrors.length > 0 ? (
              <div className="notice error" role="alert"><span>!</span><p>{[...preview.errors, ...scheduleErrors].slice(0, 5).join(" ")}</p></div>
            ) : (
              <p className="inline-feedback success">File valid. “Followed by” mengikuti nomor urut di court; waktu tetap dan “Not Before” mengikuti jam pada file.</p>
            )}
          </div>
        )}
        {state.error && <p className="inline-feedback error" role="alert">{state.error}</p>}
        {state.success && <p className="inline-feedback success" role="status">{state.success}</p>}
        <button type="submit" className="primary-button oop-generate-button" disabled={pending || !preview || preview.errors.length > 0 || scheduleErrors.length > 0 || preview.matches.length === 0}>
          {pending ? "Membuat jadwal…" : `Generate ${preview?.matches.length ?? ""} pertandingan`}
        </button>
      </form>
      <p className="oop-generator-footnote">Pastikan peserta CSV sudah diimpor ke Teams. Pertandingan group stage yang sudah ada pada kategori ini harus dihapus sebelum generate ulang.</p>
    </section>
  );
}

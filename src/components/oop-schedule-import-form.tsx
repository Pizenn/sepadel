"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { importOopScheduleAction, type ActionFeedback } from "@/app/actions/tournaments";
import { prepareOopCsv } from "@/lib/oop/csv";

const initialFeedback: ActionFeedback = {};
const MAX_FILE_SIZE = 1_000_000;

export function OopScheduleImportForm({ tournamentId }: { tournamentId: string }) {
  const [state, formAction, pending] = useActionState(importOopScheduleAction, initialFeedback);
  const [csvText, setCsvText] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const preview = useMemo(() => csvText ? prepareOopCsv(csvText) : null, [csvText]);

  useEffect(() => {
    if (state.savedAt) {
      router.refresh();
    }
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
      setFileError("Pilih file berformat .csv. Simpan Excel dengan pilihan CSV UTF-8 terlebih dahulu.");
      event.target.value = "";
      return;
    }
    try {
      const content = await file.text();
      setCsvText(content);
      setFileName(file.name);
    } catch {
      setFileError("File tidak bisa dibaca. Coba simpan ulang sebagai CSV UTF-8.");
    }
  }

  return (
    <section className="oop-import-card" aria-labelledby="oop-import-title">
      <div className="oop-import-heading">
        <div>
          <span className="section-overline">IMPORT PESERTA</span>
          <h3 id="oop-import-title">Impor nama tim dan grup dari CSV</h3>
          <p>Nama dua pemain dijadikan satu pasangan dan ditempatkan ke kategori serta grup yang tercantum dalam file.</p>
        </div>
      </div>
      <form action={formAction} className="oop-import-form">
        <input type="hidden" name="tournament_id" value={tournamentId} />
        <input type="hidden" name="csv_data" value={csvText} />
        <label className="oop-file-field">
          <span>File peserta (.csv)</span>
          <input ref={fileInput} type="file" accept=".csv,text/csv" onChange={onFileChange} disabled={pending} />
        </label>
        {fileName && <p className="oop-file-name">File dipilih: <b>{fileName}</b></p>}
        {fileError && <p className="inline-feedback error" role="alert">{fileError}</p>}
        {preview && (
          <div className="oop-import-preview" aria-live="polite">
            <div className="oop-import-summary">
              <b>{preview.teams.length} pasangan unik</b>
              <span>{preview.categoryCounts.map((item) => `${item.label}: ${item.teams} tim`).join(" / ")}</span>
            </div>
            {preview.errors.length > 0 ? (
              <div className="notice error" role="alert"><span>!</span><p>{preview.errors.slice(0, 5).join(" ")}</p></div>
            ) : (
              <p className="inline-feedback success">Validasi berhasil. Data yang akan dimasukkan hanya pasangan pemain, kategori, dan grup. Jadwal pertandingan tidak dibuat dari proses impor ini.</p>
            )}
          </div>
        )}
        {state.error && <p className="inline-feedback error" role="alert">{state.error}</p>}
        {state.success && <p className="inline-feedback success" role="status">{state.success}</p>}
        <button type="submit" className="primary-button" disabled={pending || !preview || preview.errors.length > 0 || preview.teams.length === 0}>
          {pending ? "Mengimpor tim…" : "Impor pasangan ke grup"}
        </button>
      </form>
      <p className="oop-import-footnote">Tahap ini hanya memasukkan pasangan dan grup. Setelah berhasil, buka Matches dan gunakan “Generate jadwal pertandingan” dengan file OOP yang sama. Pasangan yang sudah terdaftar tidak akan dibuat ulang.</p>
    </section>
  );
}

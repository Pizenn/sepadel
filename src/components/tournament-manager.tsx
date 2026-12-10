"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createTournamentAction,
  deleteTournamentAction,
  type CreateTournamentState,
} from "@/app/actions/tournaments";

type Tournament = {
  id: string;
  name: string;
  slug: string;
  location: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
  created_at: string;
};

const statusLabels: Record<string, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  live: "Live",
  completed: "Completed",
  cancelled: "Cancelled",
};

export function TournamentManager({ tournaments, canCreate }: { tournaments: Tournament[]; canCreate: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<CreateTournamentState>({});
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function handleCreate(formData: FormData) {
    startTransition(async () => {
      const result = await createTournamentAction({}, formData);
      setState(result);
      if (result.success) {
        setOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <>
      {state.success && <div className="notice tournament-flash" role="status"><span>✓</span><p>{state.success}</p></div>}
      {tournaments.length === 0 ? (
        <section className="tournament-empty">
          <div className="empty-icon" aria-hidden="true">▦</div>
          <h2>Belum ada turnamen</h2>
          <p>Turnamen yang dapat Anda akses akan muncul di sini setelah dibuat.</p>
          {canCreate && <button className="primary-button" type="button" onClick={() => setOpen(true)}>＋ New tournament</button>}
        </section>
      ) : (
        <section className="tournament-list" aria-label="Daftar turnamen">
          {tournaments.map((tournament) => (
            <div className="tournament-card-row" key={tournament.id}>
              <Link className="tournament-card" href={`/tournaments/${tournament.id}`}>
                <div className="tournament-card-main">
                  <span className="tournament-status">{statusLabels[tournament.status] ?? tournament.status}</span>
                  <h2>{tournament.name}</h2>
                  <p>
                    {[
                      tournament.location,
                      tournament.start_date
                        ? new Date(`${tournament.start_date}T12:00:00Z`).toLocaleDateString("id-ID", {
                            dateStyle: "long",
                            timeZone: "UTC",
                          })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Tanggal dan lokasi belum ditentukan"}
                  </p>
                </div>
                <span className="tournament-slug">/{tournament.slug}</span>
              </Link>
              {canCreate && (
                <form
                  action={deleteTournamentAction}
                  onSubmit={(e) => {
                    if (!window.confirm(`Hapus turnamen "${tournament.name}" beserta seluruh data terkait?`)) {
                      e.preventDefault();
                    }
                  }}
                >
                  <input type="hidden" name="tournament_id" value={tournament.id} />
                  <button type="submit" className="mini-danger-btn tournament-delete-btn" title="Hapus turnamen">
                    Hapus
                  </button>
                </form>
              )}
            </div>
          ))}
        </section>
      )}
      {canCreate && tournaments.length > 0 && (
        <button className="primary-button tournament-add" type="button" onClick={() => setOpen(true)}>
          ＋ New tournament
        </button>
      )}
      {!canCreate && <p className="permission-note">Pembuatan dan penghapusan turnamen tersedia untuk Super Admin.</p>}

      {open && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !pending) setOpen(false);
          }}
        >
          <section className="tournament-modal" role="dialog" aria-modal="true" aria-labelledby="create-tournament-title">
            <div className="modal-heading">
              <div>
                <span className="section-overline">EVENT MANAGEMENT</span>
                <h2 id="create-tournament-title">New tournament</h2>
              </div>
              <button className="modal-close" type="button" aria-label="Tutup form" onClick={() => setOpen(false)} disabled={pending}>
                ×
              </button>
            </div>
            <p className="modal-intro">Lengkapi informasi dasar turnamen. Field menyesuaikan kolom yang tersedia di database.</p>
            <form action={handleCreate} className="tournament-form">
              <label htmlFor="tournament-name">Tournament name <span>*</span></label>
              <input id="tournament-name" name="name" type="text" maxLength={120} autoComplete="off" placeholder="Contoh: SEPADEL Open" required disabled={pending} />
              <label htmlFor="tournament-date">Event date</label>
              <input id="tournament-date" name="start_date" type="date" disabled={pending} />
              <label htmlFor="tournament-location">Venue / location</label>
              <input id="tournament-location" name="location" type="text" maxLength={180} placeholder="Nama venue atau kota" disabled={pending} />
              <label htmlFor="tournament-status">Tournament status</label>
              <select id="tournament-status" name="status" defaultValue="draft" disabled={pending}>
                <option value="draft">Draft</option>
                <option value="scheduled">Scheduled</option>
                <option value="live">Live</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
              {state.error && <p className="auth-error" role="alert">{state.error}</p>}
              <div className="modal-actions">
                <button className="secondary-button" type="button" onClick={() => setOpen(false)} disabled={pending}>Close</button>
                <button className="primary-button" type="submit" disabled={pending}>{pending ? "Saving…" : "Create tournament"}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}

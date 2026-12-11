"use client";

import { useActionState } from "react";
import { deleteTournamentAction, type ActionFeedback } from "@/app/actions/tournaments";

const initialState: ActionFeedback = {};

export function TournamentDeleteButton({
  tournamentId,
  tournamentName,
  redirectTo,
  detail = false,
}: {
  tournamentId: string;
  tournamentName: string;
  redirectTo?: string;
  detail?: boolean;
}) {
  const [state, formAction, pending] = useActionState(deleteTournamentAction, initialState);

  return (
    <div className="tournament-delete-control">
      <form
        action={formAction}
        onSubmit={(event) => {
          if (!window.confirm(`Hapus turnamen "${tournamentName}" beserta seluruh data terkait?`)) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="tournament_id" value={tournamentId} />
        {redirectTo && <input type="hidden" name="redirect_to" value={redirectTo} />}
        <button
          type="submit"
          className={detail ? "mini-danger-btn" : "mini-danger-btn tournament-delete-btn"}
          title={`Hapus turnamen ${tournamentName}`}
          disabled={pending}
          aria-busy={pending}
        >
          {pending ? "Menghapus…" : detail ? "Hapus Turnamen" : "Hapus"}
        </button>
      </form>
      {state.error && <p className="tournament-delete-error" role="alert">{state.error}</p>}
      {state.success && <p className="tournament-delete-success" role="status">{state.success}</p>}
    </div>
  );
}

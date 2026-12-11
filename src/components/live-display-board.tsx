"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { LiveCourtCardData, LiveDisplayPayload } from "@/lib/live-display/data";
import { TournamentBracketTree } from "@/components/tournament-bracket-tree";
import { LiveBrandingCanvas } from "@/components/live-branding-canvas";
import { createDefaultBrandingConfig, type EditorConfig } from "@/components/branding-studio-editor";
import { createClient } from "@/lib/supabase/client";

export type { LiveCourtCardData };
type DisplayMode = "broadcast" | "bracket" | "split";

export function LiveDisplayBoard({
  initialPayload,
  displayMode: screenOnly = false,
  hasRequestedTournament = false,
}: {
  initialPayload: LiveDisplayPayload;
  displayMode?: boolean;
  hasRequestedTournament?: boolean;
}) {
  const router = useRouter();
  const stageRef = useRef<HTMLElement>(null);
  const [liveUpdate, setLiveUpdate] = useState<{ tournamentId: string; data: LiveDisplayPayload } | null>(null);
  const [displayMode, setDisplayMode] = useState<DisplayMode>("broadcast");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [brandingDraft, setBrandingDraft] = useState<{ tournamentId: string; config: EditorConfig; updatedAt: number } | null>(null);
  const latestFetchId = useRef(0);

  const payload = liveUpdate?.data ?? initialPayload;

  const fetchLatest = useCallback(async (tournamentId: string) => {
    const fetchId = ++latestFetchId.current;
    try {
      const qs = tournamentId ? `?tournament=${encodeURIComponent(tournamentId)}` : "";
      const res = await fetch(`/api/live-display${qs}`, { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as LiveDisplayPayload;
      if (fetchId !== latestFetchId.current || (tournamentId && next.selectedTournamentId !== tournamentId)) return;
      setLiveUpdate({ tournamentId: next.selectedTournamentId, data: next });
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    const loadDraft = (tournamentId: string) => {
      if (!tournamentId) return;
      try {
        const raw = localStorage.getItem(`sepadel:branding-preview:${tournamentId}`);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { config?: EditorConfig; updatedAt?: number };
        if (parsed.config && typeof parsed.updatedAt === "number") {
          setBrandingDraft({ tournamentId, config: parsed.config, updatedAt: parsed.updatedAt });
        }
      } catch {
        // Ignore an invalid or unavailable local preview draft.
      }
    };

    let activeTournamentId = payload.selectedTournamentId;
    if (!hasRequestedTournament) {
      try {
        const storedTournamentId = localStorage.getItem("sepadel:branding-active-tournament");
        if (storedTournamentId) activeTournamentId = storedTournamentId;
      } catch {
        // Keep the tournament chosen by the server.
      }
    }
    const initialSync = window.setTimeout(() => {
      loadDraft(activeTournamentId);
      if (activeTournamentId && activeTournamentId !== payload.selectedTournamentId) void fetchLatest(activeTournamentId);
    }, 0);

    const onStorage = (event: StorageEvent) => {
      if (event.key === `sepadel:branding-preview:${activeTournamentId}`) loadDraft(activeTournamentId);
      if (event.key === "sepadel:branding-active-tournament" && event.newValue) {
        activeTournamentId = event.newValue;
        loadDraft(activeTournamentId);
        void fetchLatest(activeTournamentId);
      }
    };
    window.addEventListener("storage", onStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("sepadel-branding-sync");
      channel.onmessage = (event: MessageEvent<{ tournamentId?: string; config?: EditorConfig; updatedAt?: number }>) => {
        const next = event.data;
        if (!next?.tournamentId || !next.config || typeof next.updatedAt !== "number") return;
        activeTournamentId = next.tournamentId;
        setBrandingDraft({ tournamentId: next.tournamentId, config: next.config, updatedAt: next.updatedAt });
        if (next.tournamentId !== payload.selectedTournamentId) void fetchLatest(next.tournamentId);
      };
    }
    return () => {
      window.clearTimeout(initialSync);
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, [fetchLatest, hasRequestedTournament, payload.selectedTournamentId]);

  useEffect(() => {
    if (!autoRefresh) return;
    let realtimeConnected = false;
    const refresh = () => {
      void fetchLatest(payload.selectedTournamentId);
    };
    const timer = setInterval(() => { if (!realtimeConnected) refresh(); }, 8000);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel("sepadel-live-sync");
        channel.onmessage = (event: MessageEvent<{ tournamentId?: string }>) => {
          if (!event.data?.tournamentId || event.data.tournamentId === payload.selectedTournamentId) refresh();
        };
      } catch {
        // Ignore
      }
    }

    let removeRealtime: (() => void) | null = null;
    if (payload.selectedTournamentId) {
      try {
        const supabase = createClient();
        const tournamentId = payload.selectedTournamentId;
        const realtime = supabase.channel(`videotron:${tournamentId}`)
          .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `tournament_id=eq.${tournamentId}` }, refresh)
          .on("postgres_changes", { event: "*", schema: "public", table: "courts", filter: `tournament_id=eq.${tournamentId}` }, refresh)
          .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `tournament_id=eq.${tournamentId}` }, refresh)
          .on("postgres_changes", { event: "*", schema: "public", table: "event_branding", filter: `tournament_id=eq.${tournamentId}` }, refresh)
          .on("postgres_changes", { event: "*", schema: "public", table: "tournaments", filter: `id=eq.${tournamentId}` }, refresh)
          .subscribe((status) => {
            realtimeConnected = status === "SUBSCRIBED";
            if (realtimeConnected) refresh();
          });
        removeRealtime = () => { void supabase.removeChannel(realtime); };
      } catch {
        // The short polling interval remains active when Realtime is unavailable.
      }
    }

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      channel?.close();
      removeRealtime?.();
    };
  }, [autoRefresh, fetchLatest, payload.selectedTournamentId]);

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  async function toggleFullscreen() {
    if (!stageRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await stageRef.current.requestFullscreen();
    }
  }

  const matchingDraft = brandingDraft?.tournamentId === payload.selectedTournamentId ? brandingDraft : null;
  const savedBrandingTime = payload.brandingUpdatedAt ? Date.parse(payload.brandingUpdatedAt) : 0;
  const activeBrandingConfig = matchingDraft && matchingDraft.updatedAt > savedBrandingTime
    ? matchingDraft.config
    : payload.brandingConfig as unknown as EditorConfig | null;
  const displayConfig = activeBrandingConfig ?? createDefaultBrandingConfig(payload.selectedTournamentName);

  return (
    <>
      {!screenOnly && (
        <div className="live-toolbar">
        <div className="live-toolbar-group">
          <label className="live-select-label">
            <span>Turnamen:</span>
            <select
              value={payload.selectedTournamentId}
              onChange={(e) => {
                const id = e.target.value;
                router.push(`/live-display?tournament=${id}`);
                void fetchLatest(id);
              }}
            >
              {payload.tournaments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.status})
                </option>
              ))}
            </select>
          </label>

          <div className="vt-mode-tabs" role="tablist" aria-label="Mode tampilan videotron">
            <button
              type="button"
              role="tab"
              aria-selected={displayMode === "broadcast"}
              className={displayMode === "broadcast" ? "active" : ""}
              onClick={() => setDisplayMode("broadcast")}
            >
              Courts Videotron
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={displayMode === "bracket"}
              className={displayMode === "bracket" ? "active" : ""}
              onClick={() => setDisplayMode("bracket")}
            >
              Live Bracket
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={displayMode === "split"}
              className={displayMode === "split" ? "active" : ""}
              onClick={() => setDisplayMode("split")}
            >
              Split View
            </button>
          </div>
        </div>

        <div className="live-toolbar-group">
          <button
            type="button"
            className={`secondary-button ${autoRefresh ? "active-toggle" : ""}`}
            onClick={() => setAutoRefresh((v) => !v)}
          >
            {autoRefresh ? "● Realtime Sync (1.5s)" : "Sync OFF"}
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void fetchLatest(payload.selectedTournamentId)}
          >
            ↻ Refresh
          </button>
          <button type="button" className="primary-button" onClick={toggleFullscreen}>
            {isFullscreen ? "Exit Fullscreen" : "⛶ Fullscreen LED"}
          </button>
        </div>
      </div>
      )}

      {/* VIDEOTRON STAGE */}
      <section ref={stageRef} className={`vt-stage ${screenOnly ? "vt-stage-branded" : ""}`}>
        {(displayMode === "broadcast" || displayMode === "split") && (
          <div
            className="vt-branding-view"
            style={{ aspectRatio: `${displayConfig.width} / ${displayConfig.height}` }}
          >
            <LiveBrandingCanvas
              config={displayConfig as unknown as Record<string, unknown>}
              tournamentName={payload.selectedTournamentName}
              courts={payload.courts}
            />
          </div>
        )}

        {(displayMode === "bracket" || displayMode === "split") && (
          <div className="vt-bracket-container">
            <TournamentBracketTree
              matches={payload.bracketMatches}
              displayMatchIds={payload.displayMatchIds}
              title={`${payload.selectedTournamentName} · LIVE MAINDRAW BRACKET`}
              subtitle="Skor terisi otomatis setelah selesai (0-0 jika belum dimulai) · Pemenang langsung melaju ke babak berikutnya"
              compact={displayMode === "split"}
            />
          </div>
        )}
      </section>
    </>
  );
}

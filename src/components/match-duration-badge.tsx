"use client";

import { useEffect, useState } from "react";
import type { MatchTiming } from "@/lib/padel/timing";

export function formatDurationMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

export function MatchDurationBadge({
  timing,
  className = "",
}: {
  timing: MatchTiming | null;
  className?: string;
}) {
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    if (!timing?.isRunning) return;
    const initial = setTimeout(() => setNowMs(Date.now()), 0);
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [timing?.isRunning]);

  if (!timing) return null;

  const elapsedMs =
    timing.accumulatedMs +
    (timing.isRunning && timing.startedAtMs !== null ? Math.max(0, nowMs - timing.startedAtMs) : 0);

  return (
    <span className={`match-timer-badge ${timing.isRunning ? "running" : ""} ${className}`.trim()}>
      <i aria-hidden="true" /> ⏱ {formatDurationMs(elapsedMs)}
    </span>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { renderEventDisplayCanvas, type DisplayMedia } from "@/components/event-display-renderer";
import type { EditorConfig } from "@/components/branding-studio-editor";
import type { LiveCourtCardData } from "@/lib/live-display/data";
import { upgradeBroadcastLayout, upgradeTennisScoreboardLayout } from "@/lib/branding-layout";

export function LiveBrandingCanvas({
  config,
  tournamentName,
  courts,
}: {
  config: Record<string, unknown>;
  tournamentName: string;
  courts: LiveCourtCardData[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageCache = useRef(new Map<string, DisplayMedia>());
  const fontFaces = useRef(new Map<string, { url: string; face: FontFace }>());
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => () => {
    fontFaces.current.forEach(({ face }) => document.fonts.delete(face));
    fontFaces.current.clear();
    imageCache.current.forEach((media) => { if (media instanceof HTMLVideoElement) media.pause(); });
    imageCache.current.clear();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const usesOriginalDefaults = (config.primaryColor === "#C7F36B" && config.secondaryColor === "#213022" && config.backgroundColor === "#101512") || (config.primaryColor === "#FF6B70" && config.secondaryColor === "#141735" && config.backgroundColor === "#090B20");
    const rawLayoutElements = Array.isArray(config.layoutElements) ? config.layoutElements : [];
    const deletedLayerIds = new Set(Array.isArray(config.deletedLayerIds) ? config.deletedLayerIds : []);
    const layoutElements = upgradeTennisScoreboardLayout(upgradeBroadcastLayout(
      rawLayoutElements,
      (config.layout as "grid" | "row" | "column") ?? "grid",
      (Array.isArray(config.sponsors) ? config.sponsors : []).map((sponsor) => String(sponsor.id)),
    )).filter((element) => !deletedLayerIds.has(String(element.id))) as unknown as EditorConfig["layoutElements"];
    const layout = {
      ...config,
      primaryColor: usesOriginalDefaults ? "#F06A70" : config.primaryColor,
      secondaryColor: usesOriginalDefaults ? "#151833" : config.secondaryColor,
      backgroundColor: usesOriginalDefaults ? "#F4F2EC" : config.backgroundColor,
      fonts: Array.isArray(config.fonts) ? config.fonts : [],
      sponsors: Array.isArray(config.sponsors) ? config.sponsors : [],
      layoutElements,
    } as unknown as EditorConfig;
    if (!canvas || !Number.isFinite(layout.width) || !Number.isFinite(layout.height) || !Array.isArray(layout.layoutElements)) return;
    canvas.width = layout.width;
    canvas.height = layout.height;
    let cancelled = false;
    const sources = [
      ...[layout.backgroundImage, layout.eventLogo].filter((source): source is string => Boolean(source)).map((source) => ({ source, video: false })),
      ...(layout.sponsors ?? []).map((item) => ({ source: item.url, video: item.mediaType === "video" })),
    ];
    const requests = sources.map(({ source, video }) => {
      if (imageCache.current.has(source)) return Promise.resolve();
      return new Promise<void>((resolve) => {
        if (video) {
          const player = document.createElement("video");
          player.crossOrigin = "anonymous";
          player.muted = true;
          player.loop = true;
          player.autoplay = true;
          player.playsInline = true;
          player.preload = "auto";
          player.oncanplay = () => { imageCache.current.set(source, player); void player.play().catch(() => undefined); resolve(); };
          player.onerror = () => resolve();
          player.src = source;
          player.load();
        } else {
          const image = new Image();
          image.onload = () => { imageCache.current.set(source, image); resolve(); };
          image.onerror = () => resolve();
          image.src = source;
        }
      });
    });
    const fonts = (layout.fonts ?? []).map(async (font) => {
      if (font.status !== "ready" || !font.url) return;
      if (fontFaces.current.get(font.id)?.url === font.url) return;
      try {
        const face = new FontFace(font.id, `url("${font.url}")`);
        await face.load();
        if (!cancelled) {
          const oldFace = fontFaces.current.get(font.id)?.face;
          if (oldFace) document.fonts.delete(oldFace);
          document.fonts.add(face);
          fontFaces.current.set(font.id, { url: font.url, face });
        }
      } catch {
        // Use the renderer's system font fallback.
      }
    });
    void Promise.all([...requests, ...fonts]).then(() => {
      if (!cancelled) renderEventDisplayCanvas(canvas, layout, tournamentName, imageCache.current, courts, nowMs);
    });
    return () => { cancelled = true; };
  }, [config, tournamentName, courts, nowMs]);

  useEffect(() => {
    const hasVideo = Array.isArray(config.sponsors) && config.sponsors.some((sponsor) => (sponsor as { mediaType?: string }).mediaType === "video");
    if (!hasVideo) {
      const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
      return () => window.clearInterval(timer);
    }
    let frame = 0;
    let lastUpdate = 0;
    const tick = (now: number) => {
      if (now - lastUpdate >= 34) {
        lastUpdate = now;
        setNowMs(Date.now());
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [config]);

  return <canvas ref={canvasRef} className="live-branding-canvas" aria-label={`Layar videotron ${tournamentName}`} />;
}

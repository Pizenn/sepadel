"use client";

import { useEffect, useRef } from "react";
import { renderEventDisplayCanvas, type DisplayMedia } from "@/components/event-display-renderer";
import type { EditorConfig } from "@/components/branding-studio-editor";
import type { LiveCourtCardData } from "@/lib/live-display/data";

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
  const imageLoads = useRef(new Map<string, Promise<void>>());
  const fontFaces = useRef(new Map<string, { url: string; face: FontFace }>());
  const renderData = useRef<{ layout: EditorConfig; tournamentName: string; courts: LiveCourtCardData[] } | null>(null);

  useEffect(() => () => {
    fontFaces.current.forEach(({ face }) => document.fonts.delete(face));
    fontFaces.current.clear();
    imageCache.current.forEach((media) => { if (media instanceof HTMLVideoElement) media.pause(); });
    imageCache.current.clear();
    imageLoads.current.clear();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const usesOriginalDefaults = (config.primaryColor === "#C7F36B" && config.secondaryColor === "#213022" && config.backgroundColor === "#101512") || (config.primaryColor === "#FF6B70" && config.secondaryColor === "#141735" && config.backgroundColor === "#090B20");
    const rawLayoutElements = Array.isArray(config.layoutElements) ? config.layoutElements : [];
    const deletedLayerIds = new Set(Array.isArray(config.deletedLayerIds) ? config.deletedLayerIds : []);
    // Display the exact geometry saved by Branding Studio. Layout upgrade
    // helpers belong to config loading/migration; running them on every live
    // render can reset manually moved layers such as sponsor assets.
    const layoutElements = rawLayoutElements.filter((element) => !deletedLayerIds.has(String((element as Record<string, unknown>).id))) as unknown as EditorConfig["layoutElements"];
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
    // Assigning canvas dimensions clears its bitmap and resets the context even
    // when the values are unchanged. Keep the live video loop from flashing by
    // resizing only when the output resolution actually changes.
    if (canvas.width !== layout.width) canvas.width = layout.width;
    if (canvas.height !== layout.height) canvas.height = layout.height;
    renderData.current = { layout, tournamentName, courts };
    let cancelled = false;
    const sources = [
      ...[layout.backgroundImage, layout.eventLogo].filter((source): source is string => Boolean(source)).map((source) => ({ source, video: false })),
      ...(layout.sponsors ?? []).map((item) => ({ source: item.url, video: item.mediaType === "video" })),
    ];
    const requests = sources.map(({ source, video }) => {
      if (imageCache.current.has(source)) return Promise.resolve();
      const pendingLoad = imageLoads.current.get(source);
      if (pendingLoad) return pendingLoad;
      const request = new Promise<void>((resolve) => {
        if (video) {
          const player = document.createElement("video");
          player.crossOrigin = "anonymous";
          player.muted = true;
          player.loop = true;
          player.autoplay = true;
          player.playsInline = true;
          player.preload = "auto";
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            imageLoads.current.delete(source);
            resolve();
          };
          player.addEventListener("canplay", () => {
            if (!imageCache.current.has(source)) imageCache.current.set(source, player);
            // A media element can emit `canplay` more than once after buffering.
            // Only start it once; subsequent readiness events must not restart it.
            if (!player.dataset.sepadelStarted) {
              player.dataset.sepadelStarted = "true";
              void player.play().catch(() => undefined);
            }
            finish();
          }, { once: true });
          player.addEventListener("error", finish, { once: true });
          player.src = source;
          player.load();
        } else {
          const image = new Image();
          image.onload = () => { imageCache.current.set(source, image); imageLoads.current.delete(source); resolve(); };
          image.onerror = () => { imageLoads.current.delete(source); resolve(); };
          image.src = source;
        }
      });
      imageLoads.current.set(source, request);
      return request;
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
      if (!cancelled) renderEventDisplayCanvas(canvas, layout, tournamentName, imageCache.current, courts, Date.now());
    });
    return () => { cancelled = true; };
  }, [config, tournamentName, courts]);

  useEffect(() => {
    const mediaUrls = [config.backgroundImage, config.eventLogo, ...(Array.isArray(config.sponsors) ? config.sponsors.map((sponsor) => (sponsor as { url?: string }).url) : [])]
      .filter((url): url is string => typeof url === "string");
    const hasAnimation = mediaUrls.some((url) => /\.(?:gif|apng|webp|avif)(?:[?#].*)?$/i.test(url))
      || (Array.isArray(config.sponsors) && config.sponsors.some((sponsor) => (sponsor as { mediaType?: string }).mediaType === "video"));
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!hasAnimation) {
      const timer = window.setInterval(() => {
        const current = renderData.current;
        if (current) renderEventDisplayCanvas(canvas, current.layout, current.tournamentName, imageCache.current, current.courts, Date.now());
      }, 1000);
      return () => window.clearInterval(timer);
    }
    let frame = 0;
    let lastUpdate = 0;
    const tick = (now: number) => {
      if (now - lastUpdate >= 34) {
        lastUpdate = now;
        const current = renderData.current;
        if (current) renderEventDisplayCanvas(canvas, current.layout, current.tournamentName, imageCache.current, current.courts, Date.now());
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [config]);

  return <canvas ref={canvasRef} className="live-branding-canvas" aria-label={`Layar videotron ${tournamentName}`} />;
}

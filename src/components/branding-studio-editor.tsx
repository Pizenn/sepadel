"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, useTransition } from "react";
import NextImage from "next/image";
import { renderEventDisplayCanvas, type DisplayMedia } from "./event-display-renderer";
import { loadBrandingConfigAction, saveBrandingConfigAction } from "@/app/actions/branding";
import { createClient } from "@/lib/supabase/client";
import type { LiveCourtCardData } from "@/lib/live-display/data";
import { upgradeBroadcastLayout, upgradeTennisScoreboardLayout } from "@/lib/branding-layout";
import styles from "./branding-studio-editor.module.css";

export type BrandingTournament = {
  id: string;
  name: string;
  status: string;
  created_at: string;
};

type Orientation = "landscape" | "portrait";
type ScoreboardLayout = "grid" | "row" | "column";
type SponsorPosition = "partner-rail" | "top-left" | "top-right" | "footer-left" | "footer-center" | "footer-right" | "custom";
type DisplayTextElement = "eventTitle" | "header" | "playerNames" | "scoreNumbers" | "courtNames" | "supportingInfo" | "footer" | "sponsorCaptions";
type FontStatus = "loading" | "ready" | "error";

export type CustomFont = {
  id: string;
  name: string;
  format: string;
  url: string;
  status: FontStatus;
  error: string | null;
};

type TypographySetting = { fontId: string | null; weight: number; size: number };
type TypographySettings = Record<DisplayTextElement, TypographySetting>;
type VisualElementType = "background" | "header-band" | "footer-band" | "event-logo" | "event-title" | "header" | "court" | "court-name" | "player-names" | "scoreboard" | "supporting-info" | "match-timer" | "partner-panel" | "partner-title" | "sponsor-placeholder" | "display-clock" | "sponsor" | "footer" | "custom-text";
type TextAlign = "left" | "center" | "right";

export type VisualElement = {
  id: string;
  name: string;
  type: VisualElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  protected: boolean;
  fontElement: DisplayTextElement | null;
  fontWeight: number;
  fontSize: number;
  textAlign: TextAlign;
  color: string;
  background: string;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  assetId: string | null;
  content?: string;
};

type SponsorAsset = {
  id: string;
  name: string;
  url: string;
  mediaType?: "image" | "video" | "animated";
  position: SponsorPosition;
};

export type EditorConfig = {
  eventName: string;
  width: number;
  height: number;
  orientation: Orientation;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  backgroundImage: string | null;
  eventLogo: string | null;
  headerText: string;
  footerText: string;
  footerSpeed: number;
  layout: ScoreboardLayout;
  sponsors: SponsorAsset[];
  fonts: CustomFont[];
  typography: TypographySettings;
  layoutElements: VisualElement[];
  deletedLayerIds: string[];
};

const BASE_TYPOGRAPHY: TypographySettings = {
  eventTitle: { fontId: null, weight: 700, size: 58 },
  header: { fontId: null, weight: 600, size: 21 },
  playerNames: { fontId: null, weight: 600, size: 25 },
  scoreNumbers: { fontId: null, weight: 700, size: 40 },
  courtNames: { fontId: null, weight: 700, size: 31 },
  supportingInfo: { fontId: null, weight: 400, size: 17 },
  footer: { fontId: null, weight: 500, size: 20 },
  sponsorCaptions: { fontId: null, weight: 600, size: 15 },
};

const TYPOGRAPHY_ELEMENTS: { key: DisplayTextElement; label: string }[] = [
  { key: "eventTitle", label: "Event title" },
  { key: "header", label: "Header" },
  { key: "playerNames", label: "Player names" },
  { key: "scoreNumbers", label: "Score numbers" },
  { key: "courtNames", label: "Court names" },
  { key: "supportingInfo", label: "Supporting information" },
  { key: "footer", label: "Footer" },
  { key: "sponsorCaptions", label: "Sponsor captions" },
];

function createElement(
  id: string,
  name: string,
  type: VisualElementType,
  x: number,
  y: number,
  width: number,
  height: number,
  zIndex: number,
  fontElement: DisplayTextElement | null = null,
  protectedElement = false,
): VisualElement {
  const defaultTextColor = type === "court-name" || type === "scoreboard" ? "#C7F36B" : "#EEF3EA";
  return {
    id, name, type, x, y, width, height, zIndex, rotation: 0, opacity: 1, visible: true,
    locked: false, protected: protectedElement, fontElement,
    fontWeight: fontElement ? BASE_TYPOGRAPHY[fontElement].weight : 400,
    fontSize: fontElement ? BASE_TYPOGRAPHY[fontElement].size : 16,
    textAlign: "left", color: defaultTextColor, background: type === "court" ? "rgba(8, 12, 10, 0.82)" : "transparent",
    borderColor: type === "court" ? "rgba(227, 239, 221, 0.2)" : "transparent",
    borderWidth: type === "court" ? 1 : 0, borderRadius: type === "court" ? 14 : 0,
    assetId: type === "sponsor" ? id.replace(/^sponsor-/, "") : null,
  };
}

function createDefaultLayout(layout: ScoreboardLayout, sponsors: SponsorAsset[] = []) {
  const elements: VisualElement[] = [
    createElement("background", "Background", "background", 0, 0, 1, 1, 0),
    { ...createElement("header-band", "Event header", "header-band", 0, 0, 1, 0.16, 1), background: "#F4F2EC", borderColor: "transparent", borderWidth: 0 },
    { ...createElement("footer-band", "Live ticker band", "footer-band", 0, 0.91, 1, 0.09, 12), background: "#151833", borderColor: "transparent", borderWidth: 0 },
    createElement("event-logo", "Event logo", "event-logo", 0.035, 0.035, 0.072, 0.09, 8),
    { ...createElement("event-title", "Event title", "event-title", 0.125, 0.035, 0.52, 0.065, 10, "eventTitle"), color: "#151833", fontSize: 48 },
    { ...createElement("header", "Event subtitle", "header", 0.127, 0.105, 0.56, 0.035, 11, "header"), color: "#6B707B", fontSize: 17 },
    { ...createElement("display-clock", "Venue clock", "display-clock", 0.79, 0.045, 0.17, 0.075, 12, "header"), color: "#151833", textAlign: "right", fontSize: 30 },
    { ...createElement("partner-panel", "Partner panel", "partner-panel", 0.775, 0.18, 0.19, 0.70, 2), background: "#151833", borderColor: "#D9D7D0", borderWidth: 1, borderRadius: 13 },
    { ...createElement("partner-title", "Partner heading", "partner-title", 0.792, 0.205, 0.155, 0.055, 45, "header"), color: "#F8F6F0", fontSize: 22 },
    { ...createElement("sponsor-placeholder", "Sponsor placeholder", "sponsor-placeholder", 0.792, 0.29, 0.155, 0.50, 44, "supportingInfo"), color: "#C9CAD3", background: "#202344", borderColor: "#414464", borderWidth: 1, borderRadius: 10, textAlign: "center", fontSize: 18 },
    { ...createElement("footer", "Live score ticker", "footer", 0.035, 0.925, 0.93, 0.045, 50, "footer"), color: "#F4F2EC", fontSize: 17 },
  ];

  const marginX = 0.035;
  const contentTop = 0.18;
  const contentHeight = 0.70;
  const contentWidth = 0.715;
  const gapX = 0.018;
  const gapY = 0.02;
  const courtBoxes = layout === "row"
    ? Array.from({ length: 4 }, (_, i) => ({ x: marginX + i * ((contentWidth + gapX) / 4), y: contentTop, width: (contentWidth - gapX * 3) / 4, height: contentHeight }))
    : layout === "column"
      ? Array.from({ length: 4 }, (_, i) => ({ x: marginX, y: contentTop + i * ((contentHeight + gapY) / 4), width: contentWidth, height: (contentHeight - gapY * 3) / 4 }))
      : Array.from({ length: 4 }, (_, i) => ({ x: marginX + (i % 2) * ((contentWidth + gapX) / 2), y: contentTop + Math.floor(i / 2) * ((contentHeight + gapY) / 2), width: (contentWidth - gapX) / 2, height: (contentHeight - gapY) / 2 }));

  courtBoxes.forEach((box, i) => {
    const courtId = i + 1;
    elements.push({ ...createElement("court-" + courtId, "Court " + courtId, "court", box.x, box.y, box.width, box.height, 2 + courtId), background: "#151833", borderColor: "#D6D4CE", borderRadius: 13 });
    elements.push(createElement(`court-name-${courtId}`, `Court ${courtId} name`, "court-name", box.x + box.width * 0.06, box.y + box.height * 0.09, box.width * 0.54, box.height * 0.18, 20 + courtId, "courtNames", true));
    elements.push({ ...createElement(`match-timer-${courtId}`, `Court ${courtId} elapsed time`, "match-timer", box.x + box.width * 0.64, box.y + box.height * 0.09, box.width * 0.30, box.height * 0.18, 20 + courtId, "supportingInfo", true), textAlign: "right", fontSize: 21 });
    elements.push(createElement("players-" + courtId, "Court " + courtId + " player names", "player-names", box.x + box.width * 0.06, box.y + box.height * 0.32, box.width * 0.44, box.height * 0.46, 24 + courtId, "playerNames", true));
    elements.push(createElement("scoreboard-" + courtId, "Court " + courtId + " tennis scoreboard", "scoreboard", box.x + box.width * 0.52, box.y + box.height * 0.28, box.width * 0.43, box.height * 0.54, 28 + courtId, "scoreNumbers", true));
    elements.push(createElement("support-" + courtId, "Court " + courtId + " match status", "supporting-info", box.x + box.width * 0.06, box.y + box.height * 0.83, box.width * 0.88, box.height * 0.09, 32 + courtId, "supportingInfo", true));
  });

  sponsors.forEach((sponsor, index) => {
    if (sponsor.position === "partner-rail") {
      const railSponsors = sponsors.filter((item) => item.position === "partner-rail");
      const sponsorIndex = railSponsors.indexOf(sponsor);
      const height = Math.min(0.15, 0.42 / Math.max(1, railSponsors.length));
      elements.push(createElement("sponsor-" + sponsor.id, "Sponsor " + (index + 1), "sponsor", 0.792, 0.29 + sponsorIndex * (height + 0.025), 0.155, height, 46 + index));
      return;
    }
    if (sponsor.position === "custom") {
      const customIndex = sponsors.filter((item) => item.position === "custom").indexOf(sponsor);
      const width = 0.18;
      const height = 0.15;
      const x = Math.min(1 - width, 0.35 + (customIndex % 4) * 0.035);
      const y = Math.min(1 - height, 0.34 + Math.floor(customIndex / 4) * 0.035);
      elements.push(createElement(`sponsor-${sponsor.id}`, `Image ${index + 1}`, "sponsor", x, y, width, height, 46 + index));
      return;
    }
    const isFooter = sponsor.position.startsWith("footer-");
    const positionIndex = sponsors.filter((item) => item.position === sponsor.position).indexOf(sponsor);
    const width = 0.095;
    const height = 0.075;
    const x = sponsor.position.endsWith("right") ? 0.965 - width - positionIndex * (width + 0.01)
      : sponsor.position.endsWith("center") ? 0.5 - width / 2 + positionIndex * (width + 0.01)
        : 0.035 + positionIndex * (width + 0.01);
    const y = isFooter ? 0.895 : 0.035 + positionIndex * 0.085;
    elements.push(createElement(`sponsor-${sponsor.id}`, `Sponsor ${index + 1}`, "sponsor", x, y, width, height, 40 + index));
  });

  return elements;
}

const BASE_CONFIG: EditorConfig = {
  eventName: "",
  width: 1920,
  height: 1080,
  orientation: "landscape",
  primaryColor: "#F06A70",
  secondaryColor: "#151833",
  backgroundColor: "#F4F2EC",
  backgroundImage: null,
  eventLogo: null,
  headerText: "LIVE SCORES · MULTI-COURT TOURNAMENT",
  footerText: "",
  footerSpeed: 22,
  layout: "grid",
  sponsors: [],
  fonts: [],
  typography: BASE_TYPOGRAPHY,
  layoutElements: createDefaultLayout("grid"),
  deletedLayerIds: [],
};

export function createDefaultBrandingConfig(eventName = ""): EditorConfig {
  return { ...BASE_CONFIG, eventName, layoutElements: createDefaultLayout("grid") };
}

function normalizeSavedConfig(saved: Partial<EditorConfig>): EditorConfig {
  const usesOriginalDefaults = (saved.primaryColor === "#C7F36B" && saved.secondaryColor === "#213022" && saved.backgroundColor === "#101512") || (saved.primaryColor === "#FF6B70" && saved.secondaryColor === "#141735" && saved.backgroundColor === "#090B20");
  const uniqueById = <T extends { id: string }>(items: T[]) => [...new Map(items.filter((item) => Boolean(item.id)).map((item) => [item.id, item])).values()];
  const savedElements = uniqueById(saved.layoutElements ?? BASE_CONFIG.layoutElements);
  const deletedLayerIds = [...new Set(saved.deletedLayerIds ?? [])];
  const deletedIds = new Set(deletedLayerIds);
  const upgradeTemplate = !savedElements.some((element) => element.id === "partner-panel");
  const sponsors = uniqueById((saved.sponsors ?? BASE_CONFIG.sponsors).map((sponsor) => ({ ...sponsor, position: upgradeTemplate ? "partner-rail" as const : sponsor.position })));
  let layoutElements = uniqueById(upgradeTennisScoreboardLayout(upgradeBroadcastLayout(savedElements as unknown as Array<Record<string, unknown>>, saved.layout ?? "grid", sponsors.map((sponsor) => sponsor.id))) as unknown as VisualElement[])
    .filter((element) => !deletedIds.has(element.id))
    .filter((element) => element.type !== "sponsor" || sponsors.some((sponsor) => sponsor.id === (element.assetId ?? element.id.replace(/^sponsor-/, ""))));
  const defaultSponsorLayers = createDefaultLayout(saved.layout ?? "grid", sponsors);
  const missingSponsorLayers = sponsors
    .filter((sponsor) => !deletedIds.has(`sponsor-${sponsor.id}`) && !layoutElements.some((element) => element.id === `sponsor-${sponsor.id}`))
    .map((sponsor) => defaultSponsorLayers.find((element) => element.id === `sponsor-${sponsor.id}`))
    .filter((element): element is VisualElement => Boolean(element));
  if (missingSponsorLayers.length) layoutElements = [...layoutElements, ...missingSponsorLayers];
  for (const element of layoutElements) {
    if (element.type === "match-timer") {
      element.visible = true;
      element.fontElement ??= "supportingInfo";
      element.fontSize = Math.max(element.fontSize, 21);
    }
  }
  const timerElements = BASE_CONFIG.layoutElements.filter((element) => element.type === "match-timer" && !deletedIds.has(element.id) && !layoutElements.some((savedElement) => savedElement.id === element.id));
  return {
    ...BASE_CONFIG,
    ...saved,
    primaryColor: usesOriginalDefaults ? BASE_CONFIG.primaryColor : saved.primaryColor ?? BASE_CONFIG.primaryColor,
    secondaryColor: usesOriginalDefaults ? BASE_CONFIG.secondaryColor : saved.secondaryColor ?? BASE_CONFIG.secondaryColor,
    backgroundColor: usesOriginalDefaults ? BASE_CONFIG.backgroundColor : saved.backgroundColor ?? BASE_CONFIG.backgroundColor,
    sponsors,
    footerText: saved.footerText === "Four-court overview" ? "" : saved.footerText ?? BASE_CONFIG.footerText,
    footerSpeed: Number.isFinite(saved.footerSpeed) ? Math.max(0, Math.min(180, Number(saved.footerSpeed))) : BASE_CONFIG.footerSpeed,
    fonts: saved.fonts?.map((font) => ({ ...font, status: "ready", error: null })) ?? [],
    layoutElements: [...layoutElements, ...timerElements],
    deletedLayerIds,
  };
}

const PRESETS = [
  { label: "1920 × 1080 · Full HD", width: 1920, height: 1080 },
  { label: "1280 × 720 · HD", width: 1280, height: 720 },
  { label: "3840 × 2160 · 4K UHD", width: 3840, height: 2160 },
  { label: "2222 × 1667 · Videotron 4:3", width: 2222, height: 1667 },
] as const;

const SPONSOR_POSITIONS: { value: SponsorPosition; label: string }[] = [
  { value: "custom", label: "Bebas · atur di canvas" },
  { value: "partner-rail", label: "Partner panel · kanan" },
  { value: "top-left", label: "Header · kiri" },
  { value: "top-right", label: "Header · kanan" },
  { value: "footer-left", label: "Footer · kiri" },
  { value: "footer-center", label: "Footer · tengah" },
  { value: "footer-right", label: "Footer · kanan" },
];

const MIN_DIMENSION = 320;
const MAX_DIMENSION = 7680;
const MAX_CANVAS_PIXELS = 33_177_600;
const MAX_FONT_FILE_SIZE = 8 * 1024 * 1024;
const FONT_MIME_TYPES: Record<string, string[]> = {
  woff2: ["font/woff2", "application/font-woff2", "application/x-font-woff2"],
  woff: ["font/woff", "application/font-woff", "application/x-font-woff"],
  ttf: ["font/ttf", "application/x-font-ttf", "application/font-sfnt"],
  otf: ["font/otf", "application/x-font-opentype", "application/vnd.ms-opentype"],
};
const GENERIC_FONT_MIME_TYPES = ["", "application/octet-stream", "application/x-font"];

function isAnimatedAsset(source: string | null | undefined) {
  return /\.(?:gif|apng|webp|avif)(?:[?#].*)?$/i.test(source ?? "");
}

function validateFontFile(file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const allowedMimeTypes = FONT_MIME_TYPES[extension];
  if (!allowedMimeTypes) return { error: "Format tidak didukung. Pilih file .woff2, .woff, .ttf, atau .otf." };
  if (file.type && !allowedMimeTypes.includes(file.type.toLowerCase()) && !GENERIC_FONT_MIME_TYPES.includes(file.type.toLowerCase())) {
    return { error: `Tipe MIME ${file.type} tidak cocok dengan ekstensi .${extension}.` };
  }
  if (file.size === 0 || file.size > MAX_FONT_FILE_SIZE) {
    return { error: file.size === 0 ? "File font kosong dan tidak dapat dimuat." : "Ukuran font maksimal 8 MB." };
  }
  return { extension, error: null };
}

function ratioLabel(width: number, height: number) {
  const ratio = width / height;
  for (const [value, label] of [[16 / 9, "16:9"], [4 / 3, "4:3"], [3 / 2, "3:2"], [1, "1:1"]] as const) {
    if (Math.abs(ratio - value) < 0.005) return label;
  }
  let a = width;
  let b = height;
  while (b !== 0) [a, b] = [b, a % b];
  return `${width / a}:${height / a}`;
}

export function BrandingStudioEditor({
  tournaments,
  loadError,
}: {
  tournaments: BrandingTournament[];
  loadError: string | null;
}) {
  const [selectedTournamentId, setSelectedTournamentId] = useState(tournaments[0]?.id ?? "");
  const [configs, setConfigs] = useState<Record<string, EditorConfig>>({});
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [validationMessage, setValidationMessage] = useState("");
  const [fontError, setFontError] = useState("");
  const [isFontDropActive, setIsFontDropActive] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [selectedElementIds, setSelectedElementIds] = useState<string[]>([]);
  const [zoom, setZoom] = useState(1);
  const [fitScale, setFitScale] = useState(0.5);
  const [showGrid, setShowGrid] = useState(false);
  const [snapGrid, setSnapGrid] = useState(true);
  const [snapAlignment, setSnapAlignment] = useState(true);
  const [alignmentGuides, setAlignmentGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [undoHistory, setUndoHistory] = useState<VisualElement[][]>([]);
  const [redoHistory, setRedoHistory] = useState<VisualElement[][]>([]);
  const [persistStatus, setPersistStatus] = useState<string | null>(null);
  const [isSavingConfig, startPersistTransition] = useTransition();
  const [isLoadingSavedConfig, setIsLoadingSavedConfig] = useState(true);
  const [isUploadingAsset, setIsUploadingAsset] = useState(false);
  const [isOpeningDisplay, setIsOpeningDisplay] = useState(false);
  const [liveCourts, setLiveCourts] = useState<LiveCourtCardData[]>([]);
  const [liveSyncStatus, setLiveSyncStatus] = useState<"connecting" | "connected" | "retrying">("connecting");
  const objectUrls = useRef(new Set<string>());
  const imageCache = useRef(new Map<string, DisplayMedia>());
  const imageLoads = useRef(new Map<string, Promise<void>>());
  const fontFaces = useRef(new Map<string, FontFace>());
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const canvasViewportRef = useRef<HTMLDivElement>(null);
  const canvasOverlayRef = useRef<HTMLDivElement>(null);
  const pointerInteraction = useRef<{
    mode: "move" | "resize";
    handle: string;
    id: string;
    startX: number;
    startY: number;
    initial: VisualElement;
    initialElements: VisualElement[];
    viewportWidth: number;
    viewportHeight: number;
  } | null>(null);

  const selectedTournament = tournaments.find((tournament) => tournament.id === selectedTournamentId);
  const config = selectedTournamentId ? configs[selectedTournamentId] ?? BASE_CONFIG : BASE_CONFIG;
  const imageSources = useMemo(
    () => [
      ...[config.backgroundImage, config.eventLogo].filter((value): value is string => Boolean(value)).map((src) => ({ src, video: false, animated: isAnimatedAsset(src) })),
      ...config.sponsors.map((sponsor) => ({ src: sponsor.url, video: sponsor.mediaType === "video", animated: sponsor.mediaType === "animated" || isAnimatedAsset(sponsor.url) })),
    ],
    [config.backgroundImage, config.eventLogo, config.sponsors],
  );

  useEffect(() => {
    if (!selectedTournamentId || isLoadingSavedConfig) return;
    try {
      localStorage.setItem("sepadel:branding-active-tournament", selectedTournamentId);
      const updatedAt = Date.now();
      localStorage.setItem(`sepadel:branding-preview:${selectedTournamentId}`, JSON.stringify({ config, updatedAt }));
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("sepadel-branding-sync");
        channel.postMessage({ tournamentId: selectedTournamentId, config, updatedAt });
        channel.close();
      }
    } catch {
      // The server-persisted configuration remains available if local storage is disabled.
    }
  }, [config, isLoadingSavedConfig, selectedTournamentId]);

  function updateConfig(patch: Partial<EditorConfig>) {
    updateTournamentConfig(selectedTournamentId, (current) => ({ ...current, ...patch }));
  }

  function updateTournamentConfig(tournamentId: string, update: (current: EditorConfig) => EditorConfig) {
    if (!tournamentId) return;
    setConfigs((current) => ({
      ...current,
      [tournamentId]: update(current[tournamentId] ?? BASE_CONFIG),
    }));
  }

  function keepBrandingDraftAvailable(tournamentId: string) {
    const updatedAt = Date.now();
    try {
      localStorage.setItem("sepadel:branding-active-tournament", tournamentId);
      localStorage.setItem(`sepadel:branding-preview:${tournamentId}`, JSON.stringify({ config, updatedAt }));
    } catch {
      // The database copy remains authoritative when local storage is unavailable.
    }
    if (typeof BroadcastChannel !== "undefined") {
      try {
        const channel = new BroadcastChannel("sepadel-branding-sync");
        channel.postMessage({ tournamentId, config, updatedAt });
        channel.close();
      } catch {
        // The local storage copy is sufficient for a newly opened display tab.
      }
    }
  }

  function saveCurrentConfig() {
    if (!selectedTournamentId || isSavingConfig || isUploadingAsset || isLoadingSavedConfig) return;
    if ([config.eventLogo, config.backgroundImage, ...config.sponsors.map((item) => item.url), ...config.fonts.map((item) => item.url)].some((url) => url?.startsWith("blob:"))) {
      setPersistStatus("Ada aset sementara yang belum tersimpan. Unggah ulang aset sebelum menyimpan layout.");
      return;
    }
    startPersistTransition(async () => {
      const result = await saveBrandingConfigAction(selectedTournamentId, JSON.stringify(config));
      setPersistStatus(result.message);
      if (result.ok) keepBrandingDraftAvailable(selectedTournamentId);
    });
  }

  async function loadSavedConfig(tournamentId = selectedTournamentId) {
    if (!tournamentId || isLoadingSavedConfig || isSavingConfig || isUploadingAsset) return;
    setIsLoadingSavedConfig(true);
    setPersistStatus("Memuat layout tersimpan dari server…");
    try {
      const result = await loadBrandingConfigAction(tournamentId);
      if (!result.ok || !result.configJson) {
        setPersistStatus(result.message);
        return;
      }
      const parsed = JSON.parse(result.configJson) as Partial<EditorConfig>;
      const loaded = normalizeSavedConfig(parsed);
      loaded.fonts = parsed.fonts?.map((font) => ({ ...font, status: "ready", error: null })) ?? [];
      setConfigs((current) => ({ ...current, [tournamentId]: loaded }));
      if (selectedTournamentId === tournamentId) {
        setSelectedElementIds([]);
        setUndoHistory([]);
        setRedoHistory([]);
      }
      setPersistStatus(`${result.message} Layout server aktif di preview.`);
    } catch {
      setPersistStatus("Layout tersimpan gagal dibaca. Coba muat ulang atau periksa format konfigurasi.");
    } finally {
      setIsLoadingSavedConfig(false);
    }
  }

  useEffect(() => {
    if (!selectedTournamentId) return;
    let cancelled = false;
    void loadBrandingConfigAction(selectedTournamentId).then((result) => {
      if (cancelled) return;
      if (!result.ok || !result.configJson) {
        setPersistStatus(result.message);
        return;
      }
      try {
        const parsed = JSON.parse(result.configJson) as Partial<EditorConfig>;
        setConfigs((current) => current[selectedTournamentId] ? current : { ...current, [selectedTournamentId]: normalizeSavedConfig(parsed) });
        setPersistStatus(result.message);
      } catch {
        setPersistStatus("Konfigurasi tersimpan tidak dapat dibaca.");
      }
    }).finally(() => { if (!cancelled) setIsLoadingSavedConfig(false); });
    return () => { cancelled = true; };
  }, [selectedTournamentId]);

  function changeLayout(elements: VisualElement[], saveHistory = true) {
    if (saveHistory) {
      setUndoHistory((current) => [...current.slice(-39), config.layoutElements]);
      setRedoHistory([]);
    }
    updateConfig({ layoutElements: elements });
  }

  function updateSelectedElements(patch: Partial<VisualElement>) {
    if (!selectedElementIds.length) return;
    changeLayout(config.layoutElements.map((element) => selectedElementIds.includes(element.id) ? { ...element, ...patch } : element));
  }

  function undoLayout() {
    const previous = undoHistory.at(-1);
    if (!previous) return;
    setUndoHistory((current) => current.slice(0, -1));
    setRedoHistory((current) => [...current, config.layoutElements]);
    const restoredIds = new Set(previous.map((element) => element.id));
    updateConfig({ layoutElements: previous, deletedLayerIds: config.deletedLayerIds.filter((id) => !restoredIds.has(id)) });
  }

  function redoLayout() {
    const next = redoHistory.at(-1);
    if (!next) return;
    setRedoHistory((current) => current.slice(0, -1));
    setUndoHistory((current) => [...current, config.layoutElements]);
    const nextIds = new Set(next.map((element) => element.id));
    const removedIds = config.layoutElements.filter((element) => !nextIds.has(element.id)).map((element) => element.id);
    updateConfig({ layoutElements: next, deletedLayerIds: [...new Set([...config.deletedLayerIds, ...removedIds])] });
  }

  function resetLayout() {
    changeLayout(createDefaultLayout(config.layout, config.sponsors));
    updateConfig({ deletedLayerIds: [] });
    setSelectedElementIds([]);
  }

  function deleteSelectedDecorativeElements() {
    const removable = config.layoutElements.filter((element) => selectedElementIds.includes(element.id));
    if (!removable.length) return;
    deleteDecorativeLayers(removable.map((element) => element.id));
    setSelectedElementIds([]);
  }

  function deleteDecorativeLayers(ids: string[]) {
    const removable = config.layoutElements.filter((element) => ids.includes(element.id));
    if (!removable.length) return;
    changeLayout(config.layoutElements.filter((element) => !removable.some((item) => item.id === element.id)), true);
    updateConfig({ deletedLayerIds: [...new Set([...config.deletedLayerIds, ...removable.map((element) => element.id)])] });
    const removedAssetIds = new Set(removable.filter((element) => element.type === "sponsor" && element.id === `sponsor-${element.assetId}`).map((element) => element.assetId));
    if (removedAssetIds.size) {
      const removedAssets = config.sponsors.filter((sponsor) => removedAssetIds.has(sponsor.id));
      removedAssets.forEach((sponsor) => revokeObjectUrl(sponsor.url));
      updateConfig({ sponsors: config.sponsors.filter((sponsor) => !removedAssetIds.has(sponsor.id)) });
    }
    setSelectedElementIds([]);
  }

  function addCustomTextLayer() {
    const id = `decor-text-${crypto.randomUUID()}`;
    const zIndex = Math.max(0, ...config.layoutElements.map((element) => element.zIndex)) + 1;
    const element = {
      ...createElement(id, "Teks baru", "custom-text", 0.36, 0.43, 0.28, 0.08, zIndex, "supportingInfo"),
      content: "Teks baru",
      protected: false,
      fontSize: 32,
      fontWeight: 700,
    };
    changeLayout([...config.layoutElements, element]);
    setSelectedElementIds([id]);
  }

  function duplicateSelectedDecorativeElements() {
    const source = config.layoutElements.filter((element) => selectedElementIds.includes(element.id) && !element.protected && element.type !== "background");
    if (!source.length) return;
    const maxZ = Math.max(0, ...config.layoutElements.map((element) => element.zIndex));
    const copies = source.map((element, index) => ({
      ...element,
      id: element.type === "sponsor" ? `sponsor-${element.assetId}-copy-${crypto.randomUUID()}` : `decor-${crypto.randomUUID()}`,
      name: `${element.name} copy`,
      x: Math.min(1 - element.width, element.x + 0.02),
      y: Math.min(1 - element.height, element.y + 0.02),
      zIndex: maxZ + index + 1,
    }));
    changeLayout([...config.layoutElements, ...copies]);
    setSelectedElementIds(copies.map((element) => element.id));
  }

  function reorderLayer(id: string, direction: -1 | 1) {
    const sorted = [...config.layoutElements].sort((a, b) => a.zIndex - b.zIndex);
    const index = sorted.findIndex((element) => element.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= sorted.length) return;
    [sorted[index], sorted[target]] = [sorted[target], sorted[index]];
    changeLayout(sorted.map((element, position) => ({ ...element, zIndex: position + 1 })));
  }

  function alignSelected(axis: "left" | "center-x" | "right" | "top" | "center-y" | "bottom") {
    const selected = config.layoutElements.filter((element) => selectedElementIds.includes(element.id));
    if (!selected.length) return;
    changeLayout(config.layoutElements.map((element) => {
      if (!selectedElementIds.includes(element.id) || element.locked) return element;
      if (axis === "left") return { ...element, x: 0 };
      if (axis === "center-x") return { ...element, x: (1 - element.width) / 2 };
      if (axis === "right") return { ...element, x: 1 - element.width };
      if (axis === "top") return { ...element, y: 0 };
      if (axis === "center-y") return { ...element, y: (1 - element.height) / 2 };
      return { ...element, y: 1 - element.height };
    }));
  }

  function distributeSelected(axis: "horizontal" | "vertical") {
    const selected = config.layoutElements.filter((element) => selectedElementIds.includes(element.id)).sort((a, b) => axis === "horizontal" ? a.x - b.x : a.y - b.y);
    if (selected.length < 3) return;
    const first = selected[0];
    const last = selected[selected.length - 1];
    if (!first || !last) return;
    const occupied = selected.reduce((sum, element) => sum + (axis === "horizontal" ? element.width : element.height), 0);
    const available = (axis === "horizontal" ? last.x + last.width - first.x : last.y + last.height - first.y) - occupied;
    const gap = Math.max(0, available / (selected.length - 1));
    let cursor = axis === "horizontal" ? first.x : first.y;
    const positions = new Map<string, number>();
    selected.forEach((element) => {
      positions.set(element.id, cursor);
      cursor += (axis === "horizontal" ? element.width : element.height) + gap;
    });
    changeLayout(config.layoutElements.map((element) => {
      if (element.locked || !positions.has(element.id)) return element;
      return axis === "horizontal" ? { ...element, x: positions.get(element.id)! } : { ...element, y: positions.get(element.id)! };
    }));
  }

  function startLayoutPointer(event: React.PointerEvent<HTMLElement>, element: VisualElement, mode: "move" | "resize") {
    event.stopPropagation();
    if (event.shiftKey) {
      setSelectedElementIds((current) => current.includes(element.id) ? current.filter((id) => id !== element.id) : [...current, element.id]);
      return;
    }
    if (!selectedElementIds.includes(element.id)) setSelectedElementIds([element.id]);
    if (element.locked) return;
    const rect = canvasOverlayRef.current?.getBoundingClientRect();
    if (!rect) return;
    const selectedIds = selectedElementIds.includes(element.id) ? selectedElementIds : [element.id];
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerInteraction.current = {
      mode, handle: (event.currentTarget as HTMLElement).dataset.resize ?? "se", id: element.id, startX: event.clientX, startY: event.clientY, initial: element,
      initialElements: config.layoutElements, viewportWidth: rect.width, viewportHeight: rect.height,
    };
    setSelectedElementIds(selectedIds);
  }

  function moveLayoutPointer(event: React.PointerEvent<HTMLElement>) {
    const interaction = pointerInteraction.current;
    if (!interaction) return;
    const dx = (event.clientX - interaction.startX) / interaction.viewportWidth;
    const dy = (event.clientY - interaction.startY) / interaction.viewportHeight;
    const movingIds = selectedElementIds.includes(interaction.id) ? selectedElementIds : [interaction.id];
    const guides: { x: number[]; y: number[] } = { x: [], y: [] };

    const nextElements = interaction.initialElements.map((element) => {
      if (!movingIds.includes(element.id) || element.locked) return element;
      const next = { ...element };
      if (interaction.mode === "move") {
        next.x += dx;
        next.y += dy;
      } else {
        if (interaction.handle.includes("w")) { next.x += dx; next.width -= dx; }
        else if (interaction.handle.includes("e")) next.width += dx;
        if (interaction.handle.includes("n")) { next.y += dy; next.height -= dy; }
        else if (interaction.handle.includes("s")) next.height += dy;
        next.width = Math.max(0.025, Math.min(1 - next.x, next.width));
        next.height = Math.max(0.025, Math.min(1 - next.y, next.height));
      }
      next.x = Math.max(0, Math.min(1 - next.width, next.x));
      next.y = Math.max(0, Math.min(1 - next.height, next.y));

      if (interaction.mode === "move" && snapGrid) {
        const step = 0.01;
        next.x = Math.round(next.x / step) * step;
        next.y = Math.round(next.y / step) * step;
      }
      if (interaction.mode === "move" && snapAlignment) {
        const candidates = interaction.initialElements.filter((other) => !movingIds.includes(other.id) && other.visible);
        const xs = [next.x, next.x + next.width / 2, next.x + next.width];
        const ys = [next.y, next.y + next.height / 2, next.y + next.height];
        let bestX = Number.POSITIVE_INFINITY;
        let bestY = Number.POSITIVE_INFINITY;
        candidates.forEach((other) => {
          const targetX = [other.x, other.x + other.width / 2, other.x + other.width];
          const targetY = [other.y, other.y + other.height / 2, other.y + other.height];
          xs.forEach((value) => targetX.forEach((target) => {
            const distance = Math.abs(value - target);
            if (distance < 0.007 && distance < bestX) { bestX = distance; next.x += target - value; guides.x = [target]; }
          }));
          ys.forEach((value) => targetY.forEach((target) => {
            const distance = Math.abs(value - target);
            if (distance < 0.007 && distance < bestY) { bestY = distance; next.y += target - value; guides.y = [target]; }
          }));
        });
      }
      next.x = Math.max(0, Math.min(1 - next.width, next.x));
      next.y = Math.max(0, Math.min(1 - next.height, next.y));
      return next;
    });
    updateConfig({ layoutElements: nextElements });
    setAlignmentGuides(guides);
  }

  function endLayoutPointer() {
    const interaction = pointerInteraction.current;
    if (!interaction) return;
    pointerInteraction.current = null;
    setAlignmentGuides({ x: [], y: [] });
    setUndoHistory((current) => [...current.slice(-39), interaction.initialElements]);
    setRedoHistory([]);
  }

  function createObjectUrl(file: File) {
    const url = URL.createObjectURL(file);
    objectUrls.current.add(url);
    return url;
  }

  function updateTypography(element: DisplayTextElement, patch: Partial<TypographySetting>) {
    updateConfig({
      typography: { ...config.typography, [element]: { ...config.typography[element], ...patch } },
      layoutElements: config.layoutElements.map((item) => item.fontElement === element ? {
        ...item,
        fontWeight: patch.weight ?? item.fontWeight,
        fontSize: patch.size ?? item.fontSize,
      } : item),
    });
  }

  function removeFont(fontId: string) {
    const font = config.fonts.find((item) => item.id === fontId);
    if (!font) return;
    const face = fontFaces.current.get(fontId);
    if (face) {
      document.fonts.delete(face);
      fontFaces.current.delete(fontId);
    }
    revokeObjectUrl(font.url);
    const typography = Object.fromEntries(Object.entries(config.typography).map(([key, setting]) => [
      key,
      setting.fontId === fontId ? { ...setting, fontId: null } : setting,
    ])) as TypographySettings;
    updateConfig({ fonts: config.fonts.filter((item) => item.id !== fontId), typography });
  }

  async function addFontFile(file: File | undefined, tournamentId: string) {
    if (!file) return;
    const validation = validateFontFile(file);
    if (validation.error || !validation.extension) { setFontError(validation.error ?? "Format font tidak dikenali."); return; }
    const extension = validation.extension;

    setFontError("");
    const id = `SepadelPreviewFont_${crypto.randomUUID().replaceAll("-", "")}`;
    const url = createObjectUrl(file);
    const entry: CustomFont = { id, name: file.name.replace(/\.[^.]+$/, ""), format: extension, url, status: "loading", error: null };
    updateTournamentConfig(tournamentId, (current) => ({ ...current, fonts: [...current.fonts, entry] }));

    try {
      const face = new FontFace(id, `url("${url}")`);
      await face.load();
      if (!objectUrls.current.has(url)) return;
      document.fonts.add(face);
      fontFaces.current.set(id, face);
      updateTournamentConfig(tournamentId, (current) => ({
        ...current,
        fonts: current.fonts.map((font) => font.id === id ? { ...font, status: "ready" } : font),
      }));
      setIsUploadingAsset(true);
      try {
        const savedUrl = await uploadBrandingAsset(file, tournamentId, "fonts");
        const persistentFace = new FontFace(id, `url("${savedUrl}")`);
        await persistentFace.load();
        document.fonts.delete(face);
        document.fonts.add(persistentFace);
        fontFaces.current.set(id, persistentFace);
        updateTournamentConfig(tournamentId, (current) => ({ ...current, fonts: current.fonts.map((font) => font.id === id ? { ...font, url: savedUrl, status: "ready" } : font) }));
        revokeObjectUrl(url);
      } catch (error) {
        setFontError(error instanceof Error ? error.message : "Font gagal disimpan.");
      } finally {
        setIsUploadingAsset(false);
      }
    } catch {
      if (!objectUrls.current.has(url)) return;
      updateTournamentConfig(tournamentId, (current) => ({
        ...current,
        fonts: current.fonts.map((font) => font.id === id ? { ...font, status: "error", error: "Browser tidak dapat membaca file font ini." } : font),
      }));
      setFontError(`${file.name} gagal dimuat. Pastikan file font valid dan tidak rusak.`);
    }
  }

  async function replaceFontFile(fontId: string, file?: File) {
    if (!file) return;
    const validation = validateFontFile(file);
    if (validation.error || !validation.extension) { setFontError(validation.error ?? "Format font tidak dikenali."); return; }
    const tournamentId = selectedTournamentId;
    const currentFont = config.fonts.find((font) => font.id === fontId);
    if (!currentFont) return;

    setFontError("");
    const oldFace = fontFaces.current.get(fontId);
    if (oldFace) document.fonts.delete(oldFace);
    fontFaces.current.delete(fontId);
    revokeObjectUrl(currentFont.url);
    const url = createObjectUrl(file);
    const loadingFont = { ...currentFont, url, format: validation.extension, status: "loading" as const, error: null };
    updateConfig({ fonts: config.fonts.map((font) => font.id === fontId ? loadingFont : font) });

    try {
      const face = new FontFace(fontId, `url("${url}")`);
      await face.load();
      if (!objectUrls.current.has(url)) return;
      document.fonts.add(face);
      fontFaces.current.set(fontId, face);
      updateTournamentConfig(tournamentId, (current) => ({ ...current, fonts: current.fonts.map((font) => font.id === fontId ? { ...loadingFont, status: "ready" } : font) }));
      setIsUploadingAsset(true);
      try {
        const savedUrl = await uploadBrandingAsset(file, tournamentId, "fonts");
        const persistentFace = new FontFace(fontId, `url("${savedUrl}")`);
        await persistentFace.load();
        document.fonts.delete(face);
        document.fonts.add(persistentFace);
        fontFaces.current.set(fontId, persistentFace);
        updateTournamentConfig(tournamentId, (current) => ({ ...current, fonts: current.fonts.map((font) => font.id === fontId ? { ...loadingFont, url: savedUrl, status: "ready" } : font) }));
        revokeObjectUrl(url);
      } catch (error) {
        setFontError(error instanceof Error ? error.message : "Font gagal disimpan.");
      } finally {
        setIsUploadingAsset(false);
      }
    } catch {
      if (!objectUrls.current.has(url)) return;
      updateTournamentConfig(tournamentId, (current) => ({ ...current, fonts: current.fonts.map((font) => font.id === fontId ? { ...loadingFont, status: "error", error: "Browser tidak dapat membaca file font ini." } : font) }));
      setFontError(`${file.name} gagal dimuat. Pastikan file font valid dan tidak rusak.`);
    }
  }

  function addFontFiles(files: FileList | File[]) {
    const fileList = Array.from(files);
    if (!fileList.length) return;
    const tournamentId = selectedTournamentId;
    void fileList.reduce((promise, file) => promise.then(() => addFontFile(file, tournamentId)), Promise.resolve());
  }

  function revokeObjectUrl(url: string | null) {
    if (url && objectUrls.current.delete(url)) {
      URL.revokeObjectURL(url);
      const media = imageCache.current.get(url);
      if (media instanceof HTMLVideoElement) media.pause();
      imageCache.current.delete(url);
      imageLoads.current.delete(url);
    }
  }

  async function uploadBrandingAsset(file: File, tournamentId: string, folder: "images" | "fonts") {
    const supabase = createClient();
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "bin";
    const path = `${tournamentId}/${folder}/${crypto.randomUUID()}.${extension}`;
    const { error } = await supabase.storage.from("event-branding").upload(path, file, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
      cacheControl: "31536000",
    });
    if (error) throw new Error(`Aset gagal disimpan: ${error.message}`);
    return supabase.storage.from("event-branding").getPublicUrl(path).data.publicUrl;
  }

  async function setUploadedImage(kind: "eventLogo" | "backgroundImage", file?: File) {
    if (!file) return;
    const tournamentId = selectedTournamentId;
    const url = createObjectUrl(file);
    revokeObjectUrl(config[kind]);
    updateConfig({ [kind]: url });
    setIsUploadingAsset(true);
    try {
      const savedUrl = await uploadBrandingAsset(file, tournamentId, "images");
      updateTournamentConfig(tournamentId, (current) => current[kind] === url ? { ...current, [kind]: savedUrl } : current);
      revokeObjectUrl(url);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gambar gagal disimpan.";
      setFontError(message);
      setPersistStatus(message);
    } finally {
      setIsUploadingAsset(false);
    }
  }

  async function replaceSponsorAsset(id: string, file?: File) {
    if (!file || !selectedTournamentId) return;
    const tournamentId = selectedTournamentId;
    const previewUrl = createObjectUrl(file);
    const mediaType = file.type.startsWith("video/") || /\.(?:mp4|webm)$/i.test(file.name)
      ? "video" as const
      : isAnimatedAsset(file.name) || file.type === "image/apng" ? "animated" as const : "image" as const;
    const previousSponsor = config.sponsors.find((item) => item.id === id);
    updateTournamentConfig(tournamentId, (current) => ({
      ...current,
      sponsors: current.sponsors.map((item) => item.id === id ? { ...item, url: previewUrl, mediaType } : item),
    }));
    setIsUploadingAsset(true);
    try {
      const savedUrl = await uploadBrandingAsset(file, tournamentId, "images");
      updateTournamentConfig(tournamentId, (current) => ({
        ...current,
        sponsors: current.sponsors.map((item) => item.id === id && item.url === previewUrl ? { ...item, url: savedUrl } : item),
      }));
      revokeObjectUrl(previewUrl);
    } catch (error) {
      updateTournamentConfig(tournamentId, (current) => ({
        ...current,
        sponsors: current.sponsors.map((item) => item.id === id && item.url === previewUrl ? { ...item, url: previousSponsor?.url ?? item.url, mediaType: previousSponsor?.mediaType ?? mediaType } : item),
      }));
      revokeObjectUrl(previewUrl);
      const message = error instanceof Error ? error.message : "Asset gagal diganti.";
      setFontError(message);
      setPersistStatus(message);
    } finally {
      setIsUploadingAsset(false);
    }
  }

  function addSponsors(files: FileList | null, position: SponsorPosition = "partner-rail") {
    if (!files?.length) return;
    const tournamentId = selectedTournamentId;
    const additions = Array.from(files).map((file) => ({
      id: crypto.randomUUID(),
      name: file.name,
      url: createObjectUrl(file),
      mediaType: file.type.startsWith("video/") || /\.(?:mp4|webm)$/i.test(file.name)
        ? "video" as const
        : isAnimatedAsset(file.name) || file.type === "image/apng" ? "animated" as const : "image" as const,
      position,
    }));
    updateTournamentConfig(tournamentId, (current) => {
      const sponsors = [...current.sponsors, ...additions];
      const addedLayers = createDefaultLayout(current.layout, sponsors).filter((element) => additions.some((sponsor) => element.id === `sponsor-${sponsor.id}`));
      return { ...current, sponsors, layoutElements: [...current.layoutElements, ...addedLayers] };
    });
    setIsUploadingAsset(true);
    void Promise.all(Array.from(files).map(async (file, index) => {
      const sponsor = additions[index];
      try {
        const savedUrl = await uploadBrandingAsset(file, tournamentId, "images");
        updateTournamentConfig(tournamentId, (current) => ({ ...current, sponsors: current.sponsors.map((item) => item.id === sponsor.id ? { ...item, url: savedUrl } : item) }));
        revokeObjectUrl(sponsor.url);
      } catch (error) {
        const message = error instanceof Error ? error.message : `Sponsor ${file.name} gagal disimpan.`;
        setFontError(message);
        setPersistStatus(message);
      }
    })).finally(() => setIsUploadingAsset(false));
  }

  function updateSponsor(id: string, patch: Partial<SponsorAsset>) {
    const currentSponsor = config.sponsors.find((sponsor) => sponsor.id === id);
    const positionChanged = patch.position !== undefined && patch.position !== currentSponsor?.position;
    const sponsors = config.sponsors.map((sponsor) => sponsor.id === id ? { ...sponsor, ...patch } : sponsor);
    const defaultLayer = positionChanged ? createDefaultLayout(config.layout, sponsors).find((element) => element.id === `sponsor-${id}`) : null;
    updateConfig({
      sponsors,
      layoutElements: config.layoutElements.map((element) => element.id === `sponsor-${id}` && defaultLayer
        ? { ...element, x: defaultLayer.x, y: defaultLayer.y }
        : element),
    });
  }

  function removeSponsor(sponsor: SponsorAsset) {
    revokeObjectUrl(sponsor.url);
    updateConfig({
      sponsors: config.sponsors.filter((asset) => asset.id !== sponsor.id),
      layoutElements: config.layoutElements.filter((element) => element.id !== `sponsor-${sponsor.id}`),
    });
  }

  function resetConfig() {
    if (!selectedTournamentId) return;
    revokeObjectUrl(config.eventLogo);
    revokeObjectUrl(config.backgroundImage);
    config.sponsors.forEach((sponsor) => revokeObjectUrl(sponsor.url));
    config.fonts.forEach((font) => {
      const face = fontFaces.current.get(font.id);
      if (face) document.fonts.delete(face);
      fontFaces.current.delete(font.id);
      revokeObjectUrl(font.url);
    });
    setConfigs((current) => {
      const next = { ...current };
      delete next[selectedTournamentId];
      return next;
    });
    setSelectedElementIds([]);
    setUndoHistory([]);
    setRedoHistory([]);
    setValidationMessage("");
  }

  function setScoreboardLayout(layout: ScoreboardLayout) {
    updateConfig({ layout, layoutElements: createDefaultLayout(layout, config.sponsors), deletedLayerIds: [] });
    setSelectedElementIds([]);
    setUndoHistory([]);
    setRedoHistory([]);
  }

  function setPreset(width: number, height: number) {
    const isVideotronPreset = width === 2222 && height === 1667;
    const nextWidth = isVideotronPreset ? width : config.orientation === "portrait" ? height : width;
    const nextHeight = isVideotronPreset ? height : config.orientation === "portrait" ? width : height;
    if (isVideotronPreset) {
      // Reflow the standard display layers for the requested 4:3 wall while
      // retaining colors, typography, logos, and user-added decorative layers.
      const sponsors = config.sponsors.map((sponsor) => sponsor.position === "custom"
        ? { ...sponsor, position: "partner-rail" as const }
        : sponsor);
      const recommended = createDefaultLayout("grid", sponsors);
      const existingById = new Map(config.layoutElements.map((element) => [element.id, element]));
      const standardIds = new Set(recommended.map((element) => element.id));
      const layoutElements = [
        ...recommended.map((element) => {
          const previous = existingById.get(element.id);
          return previous ? {
            ...element,
            ...previous,
            x: element.x,
            y: element.y,
            width: element.width,
            height: element.height,
            zIndex: element.zIndex,
          } : element;
        }),
        ...config.layoutElements.filter((element) => !standardIds.has(element.id)),
      ];
      updateConfig({ width: nextWidth, height: nextHeight, orientation: "landscape", layout: "grid", sponsors, layoutElements });
      setSelectedElementIds([]);
      setUndoHistory([]);
      setRedoHistory([]);
    } else {
      updateConfig({ width: nextWidth, height: nextHeight });
    }
    setValidationMessage("");
  }

  function setOrientation(orientation: Orientation) {
    if (orientation === config.orientation) return;
    updateConfig({ width: config.height, height: config.width, orientation });
  }

  function setDimension(axis: "width" | "height", rawValue: string) {
    const value = Number(rawValue);
    if (!Number.isInteger(value) || value < MIN_DIMENSION || value > MAX_DIMENSION) {
      setValidationMessage(`Gunakan nilai antara ${MIN_DIMENSION} dan ${MAX_DIMENSION} pixel.`);
      return;
    }
    const nextWidth = axis === "width" ? value : config.width;
    const nextHeight = axis === "height" ? value : config.height;
    if (nextWidth * nextHeight > MAX_CANVAS_PIXELS) {
      setValidationMessage("Resolusi preview terlalu besar. Kurangi salah satu dimensinya.");
      return;
    }
    updateConfig({
      [axis]: value,
      orientation: nextWidth > nextHeight ? "landscape" : nextHeight > nextWidth ? "portrait" : config.orientation,
    });
    setValidationMessage("");
  }

  async function toggleFullscreen() {
    const preview = previewRef.current;
    if (!preview) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await preview.requestFullscreen();
  }

  async function openVideotronScreen() {
    if (!selectedTournamentId || isUploadingAsset || isLoadingSavedConfig || isSavingConfig || isOpeningDisplay) return;
    if ([config.eventLogo, config.backgroundImage, ...config.sponsors.map((item) => item.url), ...config.fonts.map((item) => item.url)].some((url) => url?.startsWith("blob:"))) {
      setPersistStatus("Ada aset yang belum tersimpan. Unggah ulang aset yang gagal sebelum membuka layar.");
      return;
    }
    const url = `/live-display?tournament=${encodeURIComponent(selectedTournamentId)}&screen=1`;
    // Open a blank tab synchronously so popup blockers allow it, then publish
    // the current editor state before the live display requests its payload.
    const opened = window.open("about:blank", "_blank");
    if (!opened) {
      setPersistStatus("Izinkan pop-up untuk membuka layar videotron.");
      return;
    }
    opened.document.title = "Menyiapkan layar videotron";
    opened.document.body.textContent = "Menyimpan layout ke turnamen…";
    opened.opener = null;
    setIsOpeningDisplay(true);
    setPersistStatus("Menyimpan layout sebelum membuka layar videotron…");
    try {
      const result = await saveBrandingConfigAction(selectedTournamentId, JSON.stringify(config));
      setPersistStatus(result.message);
      if (!result.ok) {
        opened.document.body.textContent = `Layout belum tersimpan: ${result.message}`;
        return;
      }
      keepBrandingDraftAvailable(selectedTournamentId);
      opened.location.replace(url);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Terjadi kesalahan saat menyimpan layout.";
      setPersistStatus(message);
      opened.document.body.textContent = `Gagal menyiapkan layar: ${message}`;
    } finally {
      setIsOpeningDisplay(false);
    }
  }

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(document.fullscreenElement === previewRef.current);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    const viewport = canvasViewportRef.current;
    if (!viewport) return;
    const measure = () => {
      const width = Math.max(1, viewport.clientWidth - 40);
      const height = Math.max(1, viewport.clientHeight - 40);
      setFitScale(Math.max(0.05, Math.min(1, width / config.width, height / config.height)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    measure();
    return () => observer.disconnect();
  }, [config.width, config.height, isFullscreen]);

  const onKeyboardShortcut = useEffectEvent((event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName))) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redoLayout(); else undoLayout();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redoLayout();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
        event.preventDefault();
        duplicateSelectedDecorativeElements();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelectedDecorativeElements();
      } else if (event.key === "Escape") {
        setSelectedElementIds([]);
      } else if (event.key.startsWith("Arrow") && selectedElementIds.length) {
        event.preventDefault();
        const amount = event.shiftKey ? 0.01 : 1 / config.width;
        const verticalAmount = event.shiftKey ? 0.01 : 1 / config.height;
        changeLayout(config.layoutElements.map((element) => {
          if (!selectedElementIds.includes(element.id) || element.locked) return element;
          const deltaX = event.key === "ArrowLeft" ? -amount : event.key === "ArrowRight" ? amount : 0;
          const deltaY = event.key === "ArrowUp" ? -verticalAmount : event.key === "ArrowDown" ? verticalAmount : 0;
          return { ...element, x: Math.max(0, Math.min(1 - element.width, element.x + deltaX)), y: Math.max(0, Math.min(1 - element.height, element.y + deltaY)) };
        }));
      }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKeyboardShortcut);
    return () => window.removeEventListener("keydown", onKeyboardShortcut);
  }, []);

  useEffect(() => () => {
    fontFaces.current.forEach((face) => document.fonts.delete(face));
    fontFaces.current.clear();
    objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
    objectUrls.current.clear();
  }, []);

  useEffect(() => {
    if (!selectedTournamentId) return;
    let cancelled = false;
    let refreshing = false;
    let realtimeConnected = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const response = await fetch(`/api/live-display?tournament=${encodeURIComponent(selectedTournamentId)}`, { cache: "no-store" });
        if (!response.ok) {
          if (!cancelled) setLiveSyncStatus("retrying");
          return;
        }
        const payload = await response.json() as { selectedTournamentId?: string; courts?: LiveCourtCardData[] };
        if (payload.selectedTournamentId !== selectedTournamentId) {
          if (!cancelled) setLiveSyncStatus("retrying");
          return;
        }
        if (!cancelled) {
          setLiveCourts(payload.courts ?? []);
          setLiveSyncStatus("connected");
        }
      } catch {
        if (!cancelled) setLiveSyncStatus("retrying");
      } finally {
        refreshing = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => { if (!realtimeConnected) void refresh(); }, 10000);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    let removeRealtime: (() => void) | null = null;
    let broadcast: BroadcastChannel | null = null;
    try {
      const supabase = createClient();
      const realtime = supabase.channel(`branding-preview:${selectedTournamentId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `tournament_id=eq.${selectedTournamentId}` }, () => void refresh())
        .on("postgres_changes", { event: "*", schema: "public", table: "courts", filter: `tournament_id=eq.${selectedTournamentId}` }, () => void refresh())
        .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `tournament_id=eq.${selectedTournamentId}` }, () => void refresh())
        .on("postgres_changes", { event: "*", schema: "public", table: "event_branding", filter: `tournament_id=eq.${selectedTournamentId}` }, () => void refresh())
        .on("postgres_changes", { event: "*", schema: "public", table: "tournaments", filter: `id=eq.${selectedTournamentId}` }, () => void refresh())
        .subscribe((status) => {
          realtimeConnected = status === "SUBSCRIBED";
          if (realtimeConnected) void refresh();
        });
      removeRealtime = () => { void supabase.removeChannel(realtime); };
    } catch {
      // Polling and same-browser broadcasts remain available without Realtime.
    }
    if (typeof BroadcastChannel !== "undefined") {
      broadcast = new BroadcastChannel("sepadel-live-sync");
      broadcast.onmessage = (event: MessageEvent<{ tournamentId?: string }>) => {
        if (!event.data?.tournamentId || event.data.tournamentId === selectedTournamentId) void refresh();
      };
    }
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      broadcast?.close();
      removeRealtime?.();
    };
  }, [selectedTournamentId]);

  useEffect(() => {
    let cancelled = false;
    const loadFonts = async () => {
      for (const font of config.fonts) {
        if (font.status !== "ready" || !font.url || fontFaces.current.has(font.id)) continue;
        try {
          const face = new FontFace(font.id, `url("${font.url}")`);
          await face.load();
          if (cancelled) return;
          document.fonts.add(face);
          fontFaces.current.set(font.id, face);
        } catch {
          // A font that is no longer available falls back to the system font.
        }
      }
    };
    void loadFonts();
    return () => { cancelled = true; };
  }, [config.fonts]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !selectedTournament) return;

    let cancelled = false;
    const usedFontIds = Object.values(config.typography).map((setting) => setting.fontId).filter((id): id is string => Boolean(id));
    const pendingFont = config.fonts.some((font) => font.status === "loading");
    const missingImages = imageSources.some(({ src }) => !imageCache.current.has(src));
    if (pendingFont || missingImages) setPreviewReady(false);

    const requests = imageSources.map(({ src, video }) => {
      if (imageCache.current.has(src)) return Promise.resolve();
      const pending = imageLoads.current.get(src);
      if (pending) return pending;
      const request = new Promise<void>((resolve) => {
        if (video) {
          const player = document.createElement("video");
          player.crossOrigin = "anonymous";
          player.muted = true;
          player.loop = true;
          player.autoplay = true;
          player.playsInline = true;
          player.preload = "auto";
          const finish = () => { imageLoads.current.delete(src); resolve(); };
          player.addEventListener("canplay", () => {
            imageCache.current.set(src, player);
            // `canplay` may fire again after buffering. Start this persistent
            // player only once so a loop does not get repeatedly restarted.
            if (!player.dataset.sepadelStarted) {
              player.dataset.sepadelStarted = "true";
              void player.play().catch(() => undefined);
            }
            finish();
          }, { once: true });
          player.addEventListener("error", finish, { once: true });
          player.src = src;
          player.load();
        } else {
          const image = new Image();
          image.onload = () => { imageCache.current.set(src, image); imageLoads.current.delete(src); resolve(); };
          image.onerror = () => { imageLoads.current.delete(src); resolve(); };
          image.src = src;
        }
      });
      imageLoads.current.set(src, request);
      return request;
    });

    const fontRequests = usedFontIds.map((id) => {
      const font = config.fonts.find((item) => item.id === id && item.status === "ready");
      const setting = Object.values(config.typography).find((item) => item.fontId === id);
      if (!font || !setting) return Promise.resolve([] as FontFace[]);
      return document.fonts.load(`${setting.weight} ${setting.size}px "${font.id}"`).catch(() => [] as FontFace[]);
    });

    if (pendingFont) return () => { cancelled = true; };

    Promise.all([...requests, ...fontRequests]).then(() => {
      if (!cancelled) {
        renderEventDisplayCanvas(canvas, config, selectedTournament.name, imageCache.current, liveCourts, Date.now());
        setPreviewReady(true);
      }
    });

    return () => { cancelled = true; };
  }, [config, imageSources, selectedTournament, liveCourts]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !selectedTournament) return;
    const hasAnimation = imageSources.some(({ video, animated }) => video || animated);
    if (!hasAnimation) {
      const timer = window.setInterval(() => {
        renderEventDisplayCanvas(canvas, config, selectedTournament.name, imageCache.current, liveCourts, Date.now());
      }, 1000);
      return () => window.clearInterval(timer);
    }

    let frame = 0;
    let lastUpdate = 0;
    const draw = (now: number) => {
      if (now - lastUpdate >= 34) {
        lastUpdate = now;
        renderEventDisplayCanvas(canvas, config, selectedTournament.name, imageCache.current, liveCourts, Date.now());
      }
      frame = window.requestAnimationFrame(draw);
    };
    frame = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(frame);
  }, [config, imageSources, selectedTournament, liveCourts]);

  if (!tournaments.length) {
    return (
      <div className={styles.emptyPanel}>
        <div className={styles.emptyGlyph}>▦</div>
        <h2>{loadError ? "Turnamen belum dapat dimuat" : "Belum ada turnamen"}</h2>
        <p>{loadError ? "Daftar turnamen tidak dapat diakses. Coba muat ulang halaman atau periksa izin baca yang sudah tersedia." : "Buat turnamen terlebih dahulu. Editor branding akan tersedia setelah ada turnamen untuk dipilih."}</p>
      </div>
    );
  }

  const matchingPreset = PRESETS.find((preset) => config.orientation === "portrait"
    ? preset.height === config.width && preset.width === config.height
    : preset.width === config.width && preset.height === config.height);
  const presetValue = matchingPreset ? `${matchingPreset.width}x${matchingPreset.height}` : "custom";
  const ratio = config.width / config.height;
  const selectedElements = config.layoutElements.filter((element) => selectedElementIds.includes(element.id));
  const selectedElement = selectedElements.length === 1 ? selectedElements[0] : null;
  const sortedLayers = [...config.layoutElements].sort((a, b) => b.zIndex - a.zIndex);
  const viewScale = fitScale * zoom;

  return (
    <div className={styles.editor}>
      <div className={styles.editorTopline}>
        <label className={styles.tournamentPicker}>
          <span>EVENT AKTIF</span>
          <select value={selectedTournamentId} disabled={isLoadingSavedConfig || isSavingConfig || isUploadingAsset} onChange={(event) => { setIsLoadingSavedConfig(true); setPersistStatus(null); setSelectedTournamentId(event.target.value); setSelectedElementIds([]); setUndoHistory([]); setRedoHistory([]); }}>
            {tournaments.map((tournament) => <option key={tournament.id} value={tournament.id}>{tournament.name} · {tournament.status.replaceAll("_", " ")}</option>)}
          </select>
        </label>
        <div className={styles.localStatus}>
          <span />
          <span className={styles.statusMessage}>{persistStatus ?? "Preview lokal · simpan ke turnamen aktif"}</span>
          <button
            type="button"
            className={styles.resetButton}
            disabled={!selectedTournamentId || isSavingConfig || isUploadingAsset || isLoadingSavedConfig}
            onClick={() => void loadSavedConfig()}
          >
            {isLoadingSavedConfig ? "Memuat…" : "Muat dari server"}
          </button>
        </div>
      </div>

      {loadError && <div className={styles.loadError} role="status">Data turnamen belum termuat lengkap. Pengaturan preview tetap dapat dicoba untuk pilihan yang tersedia.</div>}

      <div className={styles.workspace} aria-busy={isLoadingSavedConfig} inert={isLoadingSavedConfig}>
        <aside className={styles.settingsPanel} aria-label="Pengaturan branding event">
          <div className={styles.panelHeading}>
            <div><span className={styles.panelEyebrow}>DISPLAY CONFIGURATION</span><h2>Event branding</h2></div>
            <div className={styles.panelHeadingActions}>
              <button type="button" className={styles.saveButton} disabled={!selectedTournamentId || isSavingConfig || isUploadingAsset || isLoadingSavedConfig} onClick={saveCurrentConfig} title="Simpan layout untuk live display">
                {isSavingConfig ? "Menyimpan…" : "Simpan"}
              </button>
              <button type="button" className={styles.resetButton} onClick={resetConfig} title="Kembalikan preview event ini ke pengaturan awal">Reset</button>
            </div>
          </div>

          <section className={styles.controlGroup}>
            <h3><span>01</span> Identitas event</h3>
            <label className={styles.fieldLabel} htmlFor="event-name">Nama event</label>
            <input id="event-name" className={styles.textInput} value={config.eventName || selectedTournament?.name || ""} onChange={(event) => updateConfig({ eventName: event.target.value })} maxLength={100} />
            <label className={styles.fieldLabel} htmlFor="event-logo">Logo event</label>
            <div className={styles.uploadRow}>
              <label className={styles.fileButton} htmlFor="event-logo">{config.eventLogo ? "Ganti logo" : "Pilih logo"}</label>
              <input id="event-logo" className={styles.hiddenInput} type="file" accept="image/png,image/jpeg,image/gif,image/apng,image/webp,image/avif,image/svg+xml,.apng,.avif" onChange={(event) => { setUploadedImage("eventLogo", event.target.files?.[0]); event.currentTarget.value = ""; }} />
              <span className={styles.uploadHint}>{config.eventLogo ? "Logo tampil di canvas" : "PNG, JPG, SVG, WebP"}</span>
              {config.eventLogo && <button type="button" className={styles.removeButton} onClick={() => { revokeObjectUrl(config.eventLogo); updateConfig({ eventLogo: null }); }}>Hapus</button>}
            </div>
          </section>

          <section className={styles.controlGroup}>
            <h3><span>02</span> Resolusi output</h3>
            <label className={styles.fieldLabel} htmlFor="resolution-preset">Preset</label>
            <select id="resolution-preset" className={styles.selectInput} value={presetValue} onChange={(event) => {
              const preset = PRESETS.find((item) => `${item.width}x${item.height}` === event.target.value);
              if (preset) setPreset(preset.width, preset.height);
            }}>
              {PRESETS.map((preset) => <option key={preset.label} value={`${preset.width}x${preset.height}`}>{preset.label}</option>)}
              <option value="custom">Custom</option>
            </select>
            <div className={styles.dimensionRow}>
              <label className={styles.dimensionField}><span>Width</span><input aria-label="Width pixel" type="number" min={MIN_DIMENSION} max={MAX_DIMENSION} value={config.width} onChange={(event) => setDimension("width", event.target.value)} /><small>px</small></label>
              <span className={styles.dimensionTimes}>×</span>
              <label className={styles.dimensionField}><span>Height</span><input aria-label="Height pixel" type="number" min={MIN_DIMENSION} max={MAX_DIMENSION} value={config.height} onChange={(event) => setDimension("height", event.target.value)} /><small>px</small></label>
            </div>
            <div className={styles.resolutionMeta}><span>Rasio <b>{ratioLabel(config.width, config.height)}</b></span><span>{config.width} × {config.height}px</span></div>
            {validationMessage && <p className={styles.validationMessage} role="alert">{validationMessage}</p>}
            <div className={styles.orientationButtons} role="group" aria-label="Orientasi display">
              <button type="button" aria-pressed={config.orientation === "landscape"} className={config.orientation === "landscape" ? styles.orientationActive : ""} onClick={() => setOrientation("landscape")}>▭ Landscape</button>
              <button type="button" aria-pressed={config.orientation === "portrait"} className={config.orientation === "portrait" ? styles.orientationActive : ""} onClick={() => setOrientation("portrait")}>▯ Portrait</button>
            </div>
          </section>

          <section className={styles.controlGroup}>
            <h3><span>03</span> Warna & background</h3>
            <div className={styles.colorGrid}>
              <label className={styles.colorField}><span>Primary color</span><span className={styles.colorPicker}><input aria-label="Primary color" type="color" value={config.primaryColor} onChange={(event) => updateConfig({ primaryColor: event.target.value })} /><code>{config.primaryColor}</code></span></label>
              <label className={styles.colorField}><span>Secondary color</span><span className={styles.colorPicker}><input aria-label="Secondary color" type="color" value={config.secondaryColor} onChange={(event) => updateConfig({ secondaryColor: event.target.value })} /><code>{config.secondaryColor}</code></span></label>
            </div>
            <label className={styles.fieldLabel} htmlFor="background-color">Background color</label>
            <div className={styles.colorPicker}><input id="background-color" aria-label="Background color" type="color" value={config.backgroundColor} onChange={(event) => updateConfig({ backgroundColor: event.target.value })} /><code>{config.backgroundColor}</code></div>
            <label className={styles.fieldLabel} htmlFor="background-image">Background image <span className={styles.optional}>opsional</span></label>
            <div className={styles.uploadRow}>
              <label className={styles.fileButton} htmlFor="background-image">{config.backgroundImage ? "Ganti image" : "Pilih image"}</label>
              <input id="background-image" className={styles.hiddenInput} type="file" accept="image/png,image/jpeg,image/gif,image/apng,image/webp,image/avif,.apng,.avif" onChange={(event) => { setUploadedImage("backgroundImage", event.target.files?.[0]); event.currentTarget.value = ""; }} />
              <span className={styles.uploadHint}>{config.backgroundImage ? "Image lokal aktif" : "JPG, PNG, WebP"}</span>
              {config.backgroundImage && <button type="button" className={styles.removeButton} onClick={() => { revokeObjectUrl(config.backgroundImage); updateConfig({ backgroundImage: null }); }}>Hapus</button>}
            </div>
          </section>

          <section className={styles.controlGroup}>
            <h3><span>04</span> Layout scoreboard</h3>
            <label className={styles.fieldLabel} htmlFor="scoreboard-layout">Tata letak empat court</label>
            <select id="scoreboard-layout" className={styles.selectInput} value={config.layout} onChange={(event) => setScoreboardLayout(event.target.value as ScoreboardLayout)}>
              <option value="grid">2 × 2 · Grid</option>
              <option value="row">4 kolom · Mendatar</option>
              <option value="column">4 baris · Menurun</option>
            </select>
            <label className={styles.fieldLabel} htmlFor="header-text">Teks header</label>
            <input id="header-text" className={styles.textInput} value={config.headerText} onChange={(event) => updateConfig({ headerText: event.target.value })} maxLength={70} placeholder="LIVE EVENT DISPLAY" />
            <label className={styles.fieldLabel} htmlFor="footer-text">Teks footer</label>
            <input id="footer-text" className={styles.textInput} value={config.footerText} onChange={(event) => updateConfig({ footerText: event.target.value })} maxLength={100} placeholder="Ticker otomatis dari skor pertandingan" />
            <label className={styles.fieldLabel} htmlFor="footer-speed">Kecepatan running text · {config.footerSpeed === 0 ? "Diam" : `${config.footerSpeed} px/detik`}</label>
            <input id="footer-speed" className={styles.speedRange} type="range" min={0} max={180} step={1} value={config.footerSpeed} onChange={(event) => updateConfig({ footerSpeed: Number(event.target.value) })} aria-label="Kecepatan running text footer" />
          </section>

          <section className={styles.controlGroup}>
            <div className={styles.groupTitleRow}><h3><span>05</span> Sponsor & video</h3><label className={styles.addSponsorButton} htmlFor="sponsor-files">＋ Tambah media</label></div>
              <input id="sponsor-files" className={styles.hiddenInput} type="file" accept="image/png,image/jpeg,image/gif,image/apng,image/webp,image/avif,image/svg+xml,video/mp4,video/webm,.apng,.avif,.mp4,.webm" multiple disabled={isUploadingAsset} onChange={(event) => { addSponsors(event.target.files); event.currentTarget.value = ""; }} />
            {config.sponsors.length === 0 ? <p className={styles.sponsorEmpty}>Upload logo, GIF, gambar animasi, atau video MP4/WebM untuk preview.</p> : <div className={styles.sponsorList}>{config.sponsors.map((sponsor) => <article key={sponsor.id} className={styles.sponsorItem}><div className={styles.sponsorThumb}>{sponsor.mediaType === "video" ? <video src={sponsor.url} muted autoPlay loop playsInline /> : <NextImage src={sponsor.url} alt="" width={42} height={42} unoptimized />}</div><div className={styles.sponsorDetails}><input className={styles.assetNameInput} aria-label={`Nama aset ${sponsor.name}`} value={sponsor.name} maxLength={60} disabled={isUploadingAsset} onChange={(event) => updateSponsor(sponsor.id, { name: event.target.value })} /><select aria-label={`Posisi sponsor ${sponsor.name}`} value={sponsor.position} disabled={isUploadingAsset} onChange={(event) => updateSponsor(sponsor.id, { position: event.target.value as SponsorPosition })}>{SPONSOR_POSITIONS.map((position) => <option key={position.value} value={position.value}>{position.label}</option>)}</select></div><div className={styles.sponsorActions}><label className={styles.fontReplaceButton} htmlFor={`replace-sponsor-${sponsor.id}`}>Ganti</label><input id={`replace-sponsor-${sponsor.id}`} className={styles.hiddenInput} type="file" accept="image/png,image/jpeg,image/gif,image/apng,image/webp,image/avif,image/svg+xml,video/mp4,video/webm,.apng,.avif,.mp4,.webm" disabled={isUploadingAsset} onChange={(event) => { void replaceSponsorAsset(sponsor.id, event.target.files?.[0]); event.currentTarget.value = ""; }} /><button type="button" className={styles.removeButton} aria-label={`Hapus ${sponsor.name}`} disabled={isUploadingAsset} onClick={() => removeSponsor(sponsor)}>Hapus</button></div></article>)}</div>}
          </section>

          <section className={styles.controlGroup}>
            <h3><span>06</span> Custom fonts</h3>
            <div
              className={`${styles.fontDropzone} ${isFontDropActive ? styles.fontDropzoneActive : ""}`}
              onDragOver={(event) => { event.preventDefault(); setIsFontDropActive(true); }}
              onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsFontDropActive(false); }}
              onDrop={(event) => { event.preventDefault(); setIsFontDropActive(false); addFontFiles(event.dataTransfer.files); }}
            >
              <input id="font-files" className={styles.hiddenInput} type="file" accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf" multiple onChange={(event) => { addFontFiles(event.target.files ?? []); event.currentTarget.value = ""; }} />
              <span>Tarik file font ke sini</span>
              <label htmlFor="font-files" className={styles.fontPickerButton}>Pilih file font</label>
              <small>WOFF2, WOFF, TTF, OTF · maks. 8 MB per file</small>
            </div>
            {fontError && <p className={styles.validationMessage} role="alert">{fontError}</p>}
            {config.fonts.length > 0 && <div className={styles.fontList}>{config.fonts.map((font) => (
              <article className={styles.fontItem} key={font.id}>
                <div className={styles.fontItemTop}>
                  <input className={styles.textInput} aria-label={`Nama font ${font.name}`} value={font.name} maxLength={50} onChange={(event) => updateConfig({ fonts: config.fonts.map((item) => item.id === font.id ? { ...item, name: event.target.value } : item) })} />
                  <div className={styles.fontActions}>
                    <label className={styles.fontReplaceButton} htmlFor={`replace-${font.id}`}>Ganti</label>
                    <input id={`replace-${font.id}`} className={styles.hiddenInput} type="file" accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf" onChange={(event) => { void replaceFontFile(font.id, event.target.files?.[0]); event.currentTarget.value = ""; }} />
                    <button type="button" className={styles.removeButton} aria-label={`Hapus font ${font.name}`} onClick={() => removeFont(font.id)}>Hapus</button>
                  </div>
                </div>
                <div className={styles.fontPreviewLine}>
                  <span style={{ fontFamily: font.status === "ready" ? `"${font.id}"` : "Arial, sans-serif" }}>Aa Bb 0123</span>
                  <small>{font.format.toUpperCase()} · {font.status === "loading" ? "Memuat…" : font.status === "ready" ? "Siap" : "Gagal dimuat"}</small>
                </div>
                <small className={styles.fontUsage}>Dipakai: {TYPOGRAPHY_ELEMENTS.filter(({ key }) => config.typography[key].fontId === font.id).map(({ label }) => label).join(", ") || "Belum ditetapkan"}</small>
                {font.error && <small className={styles.fontError}>{font.error}</small>}
              </article>
            ))}</div>}
            <p className={styles.fontLocalNote}>Font diunggah ke penyimpanan event dan ikut tersimpan saat konfigurasi branding disimpan.</p>
          </section>

          <section className={styles.controlGroup}>
            <h3><span>07</span> Tipografi display</h3>
            <p className={styles.typographyIntro}>Pilih font dan atur ketebalan serta ukuran tiap elemen.</p>
            <div className={styles.typographyList}>{TYPOGRAPHY_ELEMENTS.map(({ key, label }) => {
              const setting = config.typography[key];
              return <div className={styles.typographyItem} key={key}>
                <label className={styles.fieldLabel} htmlFor={`font-${key}`}>{label}</label>
                <select id={`font-${key}`} className={styles.selectInput} value={setting.fontId ?? "system"} onChange={(event) => updateTypography(key, { fontId: event.target.value === "system" ? null : event.target.value })}>
                  <option value="system">System font</option>
                  {config.fonts.filter((font) => font.status === "ready").map((font) => <option key={font.id} value={font.id}>{font.name || font.format.toUpperCase()}</option>)}
                </select>
                <div className={styles.typographyNumbers}>
                  <label><span>Weight</span><select aria-label={`${label} weight`} className={styles.selectInput} value={setting.weight} onChange={(event) => updateTypography(key, { weight: Number(event.target.value) })}>{[300, 400, 500, 600, 700, 800, 900].map((weight) => <option key={weight} value={weight}>{weight}</option>)}</select></label>
                  <label><span>Ukuran px</span><input aria-label={`${label} ukuran`} className={styles.textInput} type="number" min={8} max={160} value={setting.size} onChange={(event) => { const size = Number(event.target.value); if (Number.isInteger(size) && size >= 8 && size <= 160) updateTypography(key, { size }); }} /></label>
                </div>
              </div>;
            })}</div>
          </section>

          <section className={styles.controlGroup}>
            <div className={styles.groupTitleRow}>
              <h3><span>08</span> Layers</h3>
              <div className={styles.layerAddActions}>
                <button type="button" className={styles.resetButton} onClick={addCustomTextLayer}>＋ Teks</button>
                <label className={styles.addSponsorButton} htmlFor="decorative-image-files">＋ Gambar</label>
                <input id="decorative-image-files" className={styles.hiddenInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" multiple onChange={(event) => { addSponsors(event.target.files, "custom"); event.currentTarget.value = ""; }} />
                <button type="button" className={styles.resetButton} onClick={resetLayout}>Reset layout</button>
              </div>
            </div>
            <p className={styles.typographyIntro}>Setiap layer dapat dihapus dari daftar atau tombol Delete setelah dipilih.</p>
            <div className={styles.layerList}>{sortedLayers.map((element) => (
              <div className={`${styles.layerRow} ${selectedElementIds.includes(element.id) ? styles.layerRowActive : ""}`} key={element.id}>
                <input className={styles.layerNameInput} aria-label={`Nama layer ${element.name}`} value={element.name} onFocus={() => setSelectedElementIds([element.id])} onChange={(event) => updateConfig({ layoutElements: config.layoutElements.map((item) => item.id === element.id ? { ...item, name: event.target.value } : item) })} />
                <button type="button" className={styles.layerIconButton} aria-label={`${element.visible ? "Sembunyikan" : "Tampilkan"} ${element.name}`} onClick={() => changeLayout(config.layoutElements.map((item) => item.id === element.id ? { ...item, visible: !item.visible } : item))}>{element.visible ? "◉" : "○"}</button>
                <button type="button" className={styles.layerIconButton} aria-label={`${element.locked ? "Buka kunci" : "Kunci"} ${element.name}`} onClick={() => changeLayout(config.layoutElements.map((item) => item.id === element.id ? { ...item, locked: !item.locked } : item))}>{element.locked ? "🔒" : "◇"}</button>
                <button type="button" className={styles.layerIconButton} aria-label={`Naikkan ${element.name}`} onClick={() => reorderLayer(element.id, 1)}>↑</button>
                <button type="button" className={styles.layerIconButton} aria-label={`Turunkan ${element.name}`} onClick={() => reorderLayer(element.id, -1)}>↓</button>
                <button type="button" className={styles.layerIconButton} aria-label={`Hapus ${element.name}`} title={`Hapus ${element.name}`} onClick={() => deleteDecorativeLayers([element.id])}>×</button>
              </div>
            ))}</div>
          </section>

          {selectedElement && <section className={styles.controlGroup}>
            <div className={styles.panelHeadingCompact}><div><span className={styles.panelEyebrow}>SELECTED LAYER</span><h3>{selectedElement.name}</h3></div><button type="button" className={styles.removeButton} onClick={() => setSelectedElementIds([])}>Clear</button></div>
            {selectedElement.type === "custom-text" && <label className={styles.fieldLabel}>Isi teks<textarea className={`${styles.textInput} ${styles.selectedTextArea}`} rows={3} maxLength={240} value={selectedElement.content ?? ""} onChange={(event) => updateSelectedElements({ content: event.target.value })} /></label>}
            <div className={styles.propertyGrid}>
              <label><span>X (%)</span><input className={styles.textInput} type="number" min={0} max={100} step={0.1} value={(selectedElement.x * 100).toFixed(1)} onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) updateSelectedElements({ x: Math.max(0, Math.min(1 - selectedElement.width, value / 100)) }); }} /></label>
              <label><span>Y (%)</span><input className={styles.textInput} type="number" min={0} max={100} step={0.1} value={(selectedElement.y * 100).toFixed(1)} onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) updateSelectedElements({ y: Math.max(0, Math.min(1 - selectedElement.height, value / 100)) }); }} /></label>
              <label><span>Width (%)</span><input className={styles.textInput} type="number" min={2.5} max={100} step={0.1} value={(selectedElement.width * 100).toFixed(1)} onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) updateSelectedElements({ width: Math.max(0.025, Math.min(1 - selectedElement.x, value / 100)) }); }} /></label>
              <label><span>Height (%)</span><input className={styles.textInput} type="number" min={2.5} max={100} step={0.1} value={(selectedElement.height * 100).toFixed(1)} onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) updateSelectedElements({ height: Math.max(0.025, Math.min(1 - selectedElement.y, value / 100)) }); }} /></label>
              <label><span>Rotation (°)</span><input className={styles.textInput} type="number" min={-180} max={180} value={selectedElement.rotation} onChange={(event) => updateSelectedElements({ rotation: Number(event.target.value) || 0 })} /></label>
              <label><span>Z-index</span><input className={styles.textInput} type="number" min={0} max={999} value={selectedElement.zIndex} onChange={(event) => updateSelectedElements({ zIndex: Math.max(0, Number(event.target.value) || 0) })} /></label>
            </div>
            <label className={styles.propertyRange}><span>Opacity {Math.round(selectedElement.opacity * 100)}%</span><input type="range" min={0} max={100} value={selectedElement.opacity * 100} onChange={(event) => updateSelectedElements({ opacity: Number(event.target.value) / 100 })} /></label>
            <div className={styles.propertyToggleRow}>
              <label><input type="checkbox" checked={selectedElement.visible} onChange={(event) => updateSelectedElements({ visible: event.target.checked })} /> Visible</label>
              <label><input type="checkbox" checked={selectedElement.locked} onChange={(event) => updateSelectedElements({ locked: event.target.checked })} /> Locked</label>
            </div>
            {selectedElement.fontElement && <>
              <label className={styles.fieldLabel}>Font family</label>
              <select className={styles.selectInput} value={config.typography[selectedElement.fontElement].fontId ?? "system"} onChange={(event) => updateTypography(selectedElement.fontElement!, { fontId: event.target.value === "system" ? null : event.target.value })}>
                <option value="system">System font</option>
                {config.fonts.filter((font) => font.status === "ready").map((font) => <option key={font.id} value={font.id}>{font.name}</option>)}
              </select>
              <div className={styles.propertyGrid}>
                <label><span>Font weight</span><select className={styles.selectInput} value={selectedElement.fontWeight} onChange={(event) => updateSelectedElements({ fontWeight: Number(event.target.value) })}>{[300, 400, 500, 600, 700, 800, 900].map((weight) => <option key={weight} value={weight}>{weight}</option>)}</select></label>
                <label><span>Font size</span><input className={styles.textInput} type="number" min={8} max={160} value={selectedElement.fontSize} onChange={(event) => updateSelectedElements({ fontSize: Math.max(8, Math.min(160, Number(event.target.value) || 8)) })} /></label>
                <label><span>Text alignment</span><select className={styles.selectInput} value={selectedElement.textAlign} onChange={(event) => updateSelectedElements({ textAlign: event.target.value as TextAlign })}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
                <label><span>Color</span><input className={styles.textInput} type="color" value={/^#[0-9a-f]{6}$/i.test(selectedElement.color) ? selectedElement.color : "#EEF3EA"} onChange={(event) => updateSelectedElements({ color: event.target.value })} /></label>
              </div>
            </>}
            <div className={styles.propertyGrid}>
              <label><span>Background</span><input className={styles.textInput} value={selectedElement.background} onChange={(event) => updateSelectedElements({ background: event.target.value })} /></label>
              <label><span>Border color</span><input className={styles.textInput} value={selectedElement.borderColor} onChange={(event) => updateSelectedElements({ borderColor: event.target.value })} /></label>
              <label><span>Border width</span><input className={styles.textInput} type="number" min={0} max={40} value={selectedElement.borderWidth} onChange={(event) => updateSelectedElements({ borderWidth: Math.max(0, Math.min(40, Number(event.target.value) || 0)) })} /></label>
              <label><span>Radius</span><input className={styles.textInput} type="number" min={0} max={100} value={selectedElement.borderRadius} onChange={(event) => updateSelectedElements({ borderRadius: Math.max(0, Math.min(100, Number(event.target.value) || 0)) })} /></label>
            </div>
          </section>}
        </aside>

        <section className={styles.previewPanel} ref={previewRef} aria-label="Live preview">
          <div className={styles.previewHeader}>
            <div><span className={styles.panelEyebrow}>REALTIME CANVAS</span><h2>Live preview</h2><p>{selectedTournament?.name} <span>·</span> {config.width} × {config.height}px <span>·</span> {ratioLabel(config.width, config.height)}</p></div>
            <div className={styles.previewActions}>
              <button type="button" className={styles.outputButton} disabled={isUploadingAsset || isLoadingSavedConfig || isSavingConfig || isOpeningDisplay || !selectedTournamentId} onClick={() => void openVideotronScreen()}>{isOpeningDisplay ? "Menyimpan & membuka…" : "↗ Simpan & buka layar"}</button>
              <button type="button" className={styles.fullscreenButton} onClick={toggleFullscreen}>{isFullscreen ? "Tutup fullscreen" : "⛶ Fullscreen"}</button>
            </div>
          </div>
          {persistStatus && <p className={styles.displayStatus} role="status">{persistStatus}</p>}
          <div className={styles.canvasToolbar} role="toolbar" aria-label="Visual layout editor controls">
            <div className={styles.toolbarGroup}>
              <button type="button" disabled={!undoHistory.length} onClick={undoLayout} title="Undo (Ctrl+Z)">↶ Undo</button>
              <button type="button" disabled={!redoHistory.length} onClick={redoLayout} title="Redo (Ctrl+Shift+Z)">↷ Redo</button>
              <span className={styles.toolbarDivider} />
              <button type="button" disabled={!selectedElements.some((element) => !element.protected && element.type !== "background")} onClick={duplicateSelectedDecorativeElements} title="Duplicate (Ctrl+D)">Duplicate</button>
              <button type="button" disabled={!selectedElements.length} onClick={deleteSelectedDecorativeElements} title="Delete selected layers">Delete</button>
            </div>
            <div className={styles.toolbarGroup}>
              <button type="button" disabled={!selectedElements.length} onClick={() => alignSelected("left")} title="Align left">⇤</button>
              <button type="button" disabled={!selectedElements.length} onClick={() => alignSelected("center-x")} title="Align horizontal center">↔</button>
              <button type="button" disabled={!selectedElements.length} onClick={() => alignSelected("right")} title="Align right">⇥</button>
              <button type="button" disabled={!selectedElements.length} onClick={() => alignSelected("top")} title="Align top">⇡</button>
              <button type="button" disabled={!selectedElements.length} onClick={() => alignSelected("center-y")} title="Align vertical middle">↕</button>
              <button type="button" disabled={!selectedElements.length} onClick={() => alignSelected("bottom")} title="Align bottom">⇣</button>
              <button type="button" disabled={selectedElements.length < 3} onClick={() => distributeSelected("horizontal")} title="Distribute horizontally">Distribute</button>
              <button type="button" disabled={selectedElements.length < 3} onClick={() => distributeSelected("vertical")} title="Distribute vertically">Distribute ↓</button>
            </div>
            <div className={styles.toolbarGroup}>
              <button type="button" onClick={() => setZoom((value) => Math.max(0.25, Math.round((value - 0.1) * 10) / 10))} aria-label="Zoom out">−</button>
              <span className={styles.zoomLabel}>{Math.round(zoom * 100)}%</span>
              <button type="button" onClick={() => setZoom((value) => Math.min(2, Math.round((value + 0.1) * 10) / 10))} aria-label="Zoom in">+</button>
              <button type="button" onClick={() => setZoom(1)}>Fit</button>
              <button type="button" className={showGrid ? styles.toolbarActive : ""} onClick={() => setShowGrid((value) => !value)}>Grid</button>
              <button type="button" className={snapGrid ? styles.toolbarActive : ""} onClick={() => setSnapGrid((value) => !value)}>Snap</button>
              <button type="button" className={snapAlignment ? styles.toolbarActive : ""} onClick={() => setSnapAlignment((value) => !value)}>Align</button>
            </div>
          </div>
          <div className={styles.canvasViewport} ref={canvasViewportRef}>
            <div className={styles.canvasStage} style={{ width: config.width * viewScale, height: config.height * viewScale }}>
              <div className={styles.canvasFrame} ref={canvasOverlayRef} style={{ aspectRatio: `${config.width} / ${config.height}`, "--canvas-ratio": ratio } as React.CSSProperties & { "--canvas-ratio": number }} onPointerDown={(event) => { if (event.target === event.currentTarget) setSelectedElementIds([]); }}>
                <canvas ref={canvasRef} width={config.width} height={config.height} className={styles.canvas} aria-label={`Event display preview ${config.width} by ${config.height} pixels`} />
                {showGrid && <div className={styles.canvasGrid} aria-hidden="true" />}
                {alignmentGuides.x.map((x) => <div key={`guide-x-${x}`} className={styles.alignmentGuideVertical} style={{ left: `${x * 100}%` }} />)}
                {alignmentGuides.y.map((y) => <div key={`guide-y-${y}`} className={styles.alignmentGuideHorizontal} style={{ top: `${y * 100}%` }} />)}
                <div className={styles.canvasOverlay} aria-label="Canvas elements">
                  {[...config.layoutElements].sort((a, b) => a.zIndex - b.zIndex).filter((element) => element.visible).map((element) => {
                    const selected = selectedElementIds.includes(element.id);
                    return <div
                      key={element.id}
                      className={`${styles.layoutElementBox} ${selected ? styles.layoutElementSelected : ""} ${element.locked ? styles.layoutElementLocked : ""}`}
                      style={{ left: `${element.x * 100}%`, top: `${element.y * 100}%`, width: `${element.width * 100}%`, height: `${element.height * 100}%`, zIndex: element.zIndex, transform: `rotate(${element.rotation}deg)` }}
                      title={element.name}
                      onPointerDown={(event) => startLayoutPointer(event, element, "move")}
                      onPointerMove={moveLayoutPointer}
                      onPointerUp={endLayoutPointer}
                      onPointerCancel={endLayoutPointer}
                    >
                      {selected && <><span className={styles.selectionLabel}>{element.name}</span>{!element.locked && <>
                        <span className={`${styles.resizeHandle} ${styles.handleNw}`} data-resize="nw" onPointerDown={(event) => startLayoutPointer(event, element, "resize")} />
                        <span className={`${styles.resizeHandle} ${styles.handleN}`} data-resize="n" onPointerDown={(event) => startLayoutPointer(event, element, "resize")} />
                        <span className={`${styles.resizeHandle} ${styles.handleNe}`} data-resize="ne" onPointerDown={(event) => startLayoutPointer(event, element, "resize")} />
                        <span className={`${styles.resizeHandle} ${styles.handleE}`} data-resize="e" onPointerDown={(event) => startLayoutPointer(event, element, "resize")} />
                        <span className={`${styles.resizeHandle} ${styles.handleSe}`} data-resize="se" onPointerDown={(event) => startLayoutPointer(event, element, "resize")} />
                        <span className={`${styles.resizeHandle} ${styles.handleS}`} data-resize="s" onPointerDown={(event) => startLayoutPointer(event, element, "resize")} />
                        <span className={`${styles.resizeHandle} ${styles.handleSw}`} data-resize="sw" onPointerDown={(event) => startLayoutPointer(event, element, "resize")} />
                        <span className={`${styles.resizeHandle} ${styles.handleW}`} data-resize="w" onPointerDown={(event) => startLayoutPointer(event, element, "resize")} />
                      </>}</>}
                    </div>;
                  })}
                </div>
                {!previewReady && <div className={styles.canvasLoading} role="status">Menyiapkan preview…</div>}
              </div>
            </div>
          </div>
          <div className={styles.previewLegend}><span className={styles.previewDot} /> Perubahan layout tampil langsung <span className={styles.legendDivider}>/</span> {liveSyncStatus === "connected" ? `Live score tersambung · ${liveCourts.length} court · sinkron otomatis` : liveSyncStatus === "retrying" ? "Koneksi live score terganggu · mencoba menyambungkan kembali" : "Menyambungkan data pertandingan…"}</div>
          <p className={styles.previewNote}>Preview dan layar videotron memakai data pertandingan serta layout turnamen yang sama.</p>
        </section>
      </div>
    </div>
  );
}


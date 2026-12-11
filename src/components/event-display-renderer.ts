import type { EditorConfig } from "./branding-studio-editor";
import type { LiveCourtCardData } from "@/lib/live-display/data";

function fontFamily(config: EditorConfig, fontId: string | null) {
  if (!fontId) return "Arial, sans-serif";
  const font = config.fonts.find((item) => item.id === fontId && item.status === "ready");
  return font ? `"${font.id}"` : "Arial, sans-serif";
}

function drawContain(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  maxWidth: number,
  maxHeight: number,
) {
  const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.drawImage(image, x + (maxWidth - width) / 2, y + (maxHeight - height) / 2, width, height);
}

function drawCover(context: CanvasRenderingContext2D, image: HTMLImageElement, width: number, height: number) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  context.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

export function renderEventDisplayCanvas(
  canvas: HTMLCanvasElement,
  config: EditorConfig,
  tournamentName: string,
  images: Map<string, HTMLImageElement>,
  courts: LiveCourtCardData[],
  nowMs: number,
) {
  const context = canvas.getContext("2d");
  if (!context) return;

  const width = config.width;
  const height = config.height;
  context.clearRect(0, 0, width, height);
  const elements = [...config.layoutElements].filter((element) => element.visible).sort((a, b) => a.zIndex - b.zIndex);
  const resolutionScale = height / 1080;

  elements.forEach((element) => {
    const x = element.x * width;
    const y = element.y * height;
    const boxWidth = element.width * width;
    const boxHeight = element.height * height;
    const centerX = x + boxWidth / 2;
    const centerY = y + boxHeight / 2;
    context.save();
    context.globalAlpha = element.opacity;
    context.translate(centerX, centerY);
    context.rotate((element.rotation * Math.PI) / 180);
    context.translate(-centerX, -centerY);

    if (element.background !== "transparent" || element.type === "background" || element.type === "court" || element.type === "header-band" || element.type === "footer-band") {
      context.fillStyle = element.type === "background" ? (element.background === "transparent" ? config.backgroundColor : element.background)
        : element.type === "header-band" ? (element.background === "transparent" ? config.secondaryColor : element.background)
          : element.type === "footer-band" ? (element.background === "transparent" ? "rgba(8, 10, 26, 0.96)" : element.background)
            : element.type === "court" && element.background === "rgba(8, 12, 10, 0.82)" ? config.secondaryColor
              : element.background;
      context.beginPath();
      context.roundRect(x, y, boxWidth, boxHeight, Math.min(element.borderRadius * resolutionScale, boxHeight / 2, boxWidth / 2));
      context.fill();
    }
    if (element.borderWidth > 0 && element.borderColor !== "transparent") {
      context.strokeStyle = element.borderColor;
      context.lineWidth = Math.max(1, element.borderWidth * resolutionScale);
      context.stroke();
    }

    if (element.type === "background" && config.backgroundImage) {
      const image = images.get(config.backgroundImage);
      if (image) {
        drawCover(context, image, width, height);
        context.fillStyle = "rgba(5, 8, 7, 0.42)";
        context.fillRect(0, 0, width, height);
      }
    } else if (element.type === "event-logo" && config.eventLogo) {
      const image = images.get(config.eventLogo);
      if (image) drawContain(context, image, x, y, boxWidth, boxHeight);
    } else if (element.type === "sponsor") {
      const sponsor = config.sponsors.find((item) => item.id === element.assetId);
      const image = sponsor ? images.get(sponsor.url) : null;
      if (image && sponsor) {
        drawContain(context, image, x, y, boxWidth, boxHeight * 0.78);
        context.fillStyle = element.color;
        context.font = `${element.fontWeight} ${Math.min(element.fontSize * resolutionScale, boxHeight * 0.18)}px ${fontFamily(config, config.typography.sponsorCaptions.fontId)}`;
        context.textAlign = element.textAlign;
        context.textBaseline = "bottom";
        context.fillText(sponsor.name, element.textAlign === "left" ? x : element.textAlign === "right" ? x + boxWidth : centerX, y + boxHeight, boxWidth);
      }
    } else if (element.fontElement) {
      let text = "";
      const courtNumber = Number(element.id.match(/(?:court-name|players|scoreboard|support|match-timer)-(\d+)/)?.[1] ?? 0);
      const court = courtNumber > 0 ? courts.find((item) => item.courtNumber === courtNumber) : undefined;
      if (element.type === "event-title") text = config.eventName.trim() || tournamentName || "Event name";
      else if (element.type === "header") text = config.headerText.trim() || "LIVE SCORES · MULTI-COURT TOURNAMENT";
      else if (element.type === "footer") {
        const liveTicker = courts.filter((item) => item.matchStatus !== "idle").map((item) => {
          if (item.matchStatus === "completed") return `${item.courtName}: PEMENANG ${item.winnerName ?? "BELUM DITENTUKAN"}`;
          if (item.matchStatus === "upcoming") {
            return `${item.courtName}: UPCOMING NEXT · ${item.teamA} vs ${item.teamB}`;
          }
          const score = `${item.currentGames?.a ?? 0}-${item.currentGames?.b ?? 0} ${item.pointsA}-${item.pointsB}`;
          return `${item.courtName}: ${item.teamA} vs ${item.teamB} · ${score}`;
        }).join("     •     ");
        text = config.footerText.trim() || liveTicker || "LIVE SCORES  •  PERTANDINGAN AKAN TAMPIL DI SINI";
      }
      else if (element.type === "display-clock") text = nowMs > 0 ? `${new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta", hourCycle: "h23" }).format(new Date(nowMs))} WIB` : "";
      else if (element.type === "partner-title") text = "OUR PARTNERS";
      else if (element.type === "sponsor-placeholder") text = config.sponsors.length ? "" : "OFFICIAL PARTNER";
      else if (element.type === "court-name") text = (court?.courtName ?? `COURT ${courtNumber}`).toUpperCase();
      else if (element.type === "player-names") text = court
        ? `${court.serving === "A" ? "● " : "  "}${court.teamA}${court.teamB && court.teamB !== "—" ? `\n${court.serving === "B" ? "● " : "  "}${court.teamB}` : ""}`
        : "MENUNGGU PERTANDINGAN";
      else if (element.type === "scoreboard") text = "";
      else if (element.type === "supporting-info") text = court
        ? court.matchStatus === "completed"
          ? `PEMENANG · ${(court.winnerName || "BELUM DITENTUKAN").toUpperCase()}`
          : court.matchStatus === "idle"
          ? "COURT SIAP · MENUNGGU MATCH"
          : court.matchStatus === "upcoming"
          ? "UPCOMING NEXT"
          : `${court.sets.length ? `SETS ${court.sets.map(({ a, b }) => `${a}–${b}`).join(" / ")} · ` : ""}${court.matchStatus.toUpperCase()} · SERVE ${court.serving ?? "A"}${court.matchStatus === "live" ? " · IN PLAY" : ""}`
        : "BELUM ADA DATA MATCH";
      else if (element.type === "match-timer") {
        const timing = court?.timing;
        const elapsedMs = timing
          ? timing.accumulatedMs + (timing.isRunning && timing.startedAtMs !== null ? Math.max(0, nowMs - timing.startedAtMs) : 0)
          : 0;
        const seconds = Math.floor(elapsedMs / 1000);
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const remainder = seconds % 60;
        const pad = (value: number) => String(value).padStart(2, "0");
        const duration = hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(remainder)}` : `${pad(minutes)}:${pad(remainder)}`;
        text = court?.matchStatus === "upcoming"
          ? "UPCOMING NEXT"
          : court?.matchStatus === "live" || court?.matchStatus === "paused" || court?.matchStatus === "completed"
            ? `WAKTU ${duration}`
            : court ? "WAKTU 00:00" : "WAKTU —:—";
      }

      context.beginPath();
      context.rect(x, y, boxWidth, boxHeight);
      context.clip();
      context.font = `${element.fontWeight} ${Math.min(element.fontSize * resolutionScale, boxHeight * 0.8)}px ${fontFamily(config, config.typography[element.fontElement].fontId)}`;
      context.textAlign = element.textAlign;
      context.textBaseline = "middle";
      context.fillStyle = element.type === "court-name" || element.type === "scoreboard" || (element.type === "supporting-info" && court?.matchStatus === "completed") ? config.primaryColor : element.color;
      const textX = element.textAlign === "left" ? x : element.textAlign === "right" ? x + boxWidth : centerX;
      if (element.type === "player-names") {
        const rows = text.split("\n");
        context.textAlign = "left";
        context.fillStyle = element.color;
        const rowCenters = rows.length > 1 ? [0.43, 0.78] : [0.6];
        rows.forEach((row, index) => context.fillText(row, x, y + boxHeight * rowCenters[index], boxWidth));
      } else if (element.type === "scoreboard") {
        const labels = ["SET 1", "SET 2", "SET 3", "GAME", "POINT"];
        const columns = labels.length;
        const colWidth = boxWidth / columns;
        const scale = resolutionScale;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillStyle = element.color;
        context.font = `700 ${Math.max(10, Math.min(15 * scale, boxHeight * 0.13))}px ${fontFamily(config, config.typography.supportingInfo.fontId)}`;
        labels.forEach((label, index) => context.fillText(label, x + colWidth * (index + 0.5), y + boxHeight * 0.12, colWidth));
        const rows = [
          { side: "a" as const, point: court?.pointsA },
          { side: "b" as const, point: court?.pointsB },
        ];
        rows.forEach(({ side, point }, rowIndex) => {
          const centerY = y + boxHeight * (rowIndex === 0 ? 0.43 : 0.78);
          context.fillStyle = element.type === "scoreboard" ? config.primaryColor : element.color;
          context.font = `700 ${Math.max(13, Math.min(element.fontSize * scale, boxHeight * 0.28))}px ${fontFamily(config, config.typography.scoreNumbers.fontId)}`;
          const values: string[] = [0, 1, 2].map((index) => String(court?.sets[index]?.[side] ?? "—"));
          values.push(String(court?.currentGames?.[side] ?? "—"));
          values.push(court?.matchStatus === "idle" ? "—" : court?.matchStatus === "completed" ? "—" : point ?? "0");
          values.forEach((value, index) => context.fillText(String(value), x + colWidth * (index + 0.5), centerY, colWidth));
        });
      } else if (element.type === "footer") {
        context.textAlign = "left";
        const ticker = `${text}     •     `;
        const tickerWidth = Math.max(boxWidth, context.measureText(ticker).width);
        const offset = nowMs > 0 ? (nowMs / 45) % tickerWidth : 0;
        for (let tickerX = x - offset; tickerX < x + boxWidth; tickerX += tickerWidth) context.fillText(ticker, tickerX, centerY);
      } else {
        context.fillText(text, textX, centerY, boxWidth);
      }
    }

    context.restore();
  });
}


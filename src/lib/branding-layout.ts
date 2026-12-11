type LayoutName = "grid" | "row" | "column";
type LayoutLayer = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  [key: string]: unknown;
};

function makeLayer(
  id: string,
  name: string,
  type: string,
  x: number,
  y: number,
  width: number,
  height: number,
  zIndex: number,
  fontSize: number,
  color: string,
  background = "transparent",
  textAlign = "left",
): LayoutLayer {
  return {
    id, name, type, x, y, width, height, zIndex, rotation: 0, opacity: 1,
    visible: true, locked: false, protected: true, fontElement: type === "background" || type === "header-band" || type === "footer-band" || type === "court" || type === "partner-panel" ? null : "supportingInfo",
    fontWeight: 700, fontSize, textAlign, color, background,
    borderColor: "transparent", borderWidth: 0, borderRadius: 0, assetId: null,
  };
}

export function upgradeBroadcastLayout(
  input: Array<Record<string, unknown>>,
  layout: LayoutName = "grid",
  sponsorIds: string[] = [],
): Array<Record<string, unknown>> {
  if (input.some((layer) => layer.id === "partner-panel")) {
    const elements = input.map((layer) => ({ ...layer }));
    const gapX = 0.018;
    const gapY = 0.02;
    const oldTop = 0.19;
    const oldHeight = 0.68;
    const oldWidth = 0.705;
    const left = 0.035;
    const oldCourtBoxes = layout === "row"
      ? Array.from({ length: 4 }, (_, i) => ({ x: left + i * ((oldWidth + gapX) / 4), y: oldTop, width: (oldWidth - gapX * 3) / 4, height: oldHeight }))
      : layout === "column"
        ? Array.from({ length: 4 }, (_, i) => ({ x: left, y: oldTop + i * ((oldHeight + gapY) / 4), width: oldWidth, height: (oldHeight - gapY * 3) / 4 }))
        : Array.from({ length: 4 }, (_, i) => ({ x: left + (i % 2) * ((oldWidth + gapX) / 2), y: oldTop + Math.floor(i / 2) * ((oldHeight + gapY) / 2), width: (oldWidth - gapX) / 2, height: (oldHeight - gapY) / 2 }));
    const isUntouchedLegacyTemplate = oldCourtBoxes.every((box, index) => {
      const layer = elements.find((item) => item.id === `court-${index + 1}`);
      return layer && Math.abs(Number(layer.x) - box.x) < 0.001 && Math.abs(Number(layer.y) - box.y) < 0.001
        && Math.abs(Number(layer.width) - box.width) < 0.001 && Math.abs(Number(layer.height) - box.height) < 0.001;
    });
    if (isUntouchedLegacyTemplate) {
      const contentTop = 0.18;
      const contentHeight = 0.70;
      const contentWidth = 0.715;
      const newCourtBoxes = layout === "row"
        ? Array.from({ length: 4 }, (_, i) => ({ x: left + i * ((contentWidth + gapX) / 4), y: contentTop, width: (contentWidth - gapX * 3) / 4, height: contentHeight }))
        : layout === "column"
          ? Array.from({ length: 4 }, (_, i) => ({ x: left, y: contentTop + i * ((contentHeight + gapY) / 4), width: contentWidth, height: (contentHeight - gapY * 3) / 4 }))
          : Array.from({ length: 4 }, (_, i) => ({ x: left + (i % 2) * ((contentWidth + gapX) / 2), y: contentTop + Math.floor(i / 2) * ((contentHeight + gapY) / 2), width: (contentWidth - gapX) / 2, height: (contentHeight - gapY) / 2 }));
      newCourtBoxes.forEach((box, index) => {
        const number = index + 1;
        const patchLayer = (id: string, patch: Record<string, unknown>) => {
          const layer = elements.find((item) => item.id === id);
          if (layer) Object.assign(layer, patch);
        };
        patchLayer(`court-${number}`, box);
        patchLayer(`court-name-${number}`, { x: box.x + box.width * 0.06, y: box.y + box.height * 0.09, width: box.width * 0.54, height: box.height * 0.18 });
        patchLayer(`match-timer-${number}`, { x: box.x + box.width * 0.64, y: box.y + box.height * 0.09, width: box.width * 0.30, height: box.height * 0.18 });
        patchLayer(`players-${number}`, { x: box.x + box.width * 0.06, y: box.y + box.height * 0.32, width: box.width * 0.44, height: box.height * 0.46 });
        patchLayer(`scoreboard-${number}`, { x: box.x + box.width * 0.52, y: box.y + box.height * 0.28, width: box.width * 0.43, height: box.height * 0.54 });
        patchLayer(`support-${number}`, { x: box.x + box.width * 0.06, y: box.y + box.height * 0.83, width: box.width * 0.88, height: box.height * 0.09 });
      });
      const partner = elements.find((item) => item.id === "partner-panel");
      if (partner) Object.assign(partner, { x: 0.775, y: 0.18, width: 0.19, height: 0.70 });
      const title = elements.find((item) => item.id === "partner-title");
      if (title) Object.assign(title, { x: 0.792, y: 0.205, width: 0.155, height: 0.055 });
      const placeholder = elements.find((item) => item.id === "sponsor-placeholder");
      if (placeholder) Object.assign(placeholder, { x: 0.792, y: 0.29, width: 0.155, height: 0.50 });
      sponsorIds.forEach((id, index) => {
        const layer = elements.find((item) => item.id === `sponsor-${id}`);
        if (layer) Object.assign(layer, { x: 0.792, y: 0.29 + index * (Math.min(0.15, 0.42 / Math.max(1, sponsorIds.length)) + 0.025), width: 0.155 });
      });
    }
    for (let number = 1; number <= 4; number++) {
      const id = `match-timer-${number}`;
      const court = elements.find((layer) => layer.id === `court-${number}`);
      if (!court) continue;
      const x = Number(court.x ?? 0);
      const y = Number(court.y ?? 0);
      const width = Number(court.width ?? 0);
      const height = Number(court.height ?? 0);
      const existingTimer = elements.find((layer) => layer.id === id);
      if (existingTimer) {
        existingTimer.visible = true;
        existingTimer.fontElement ??= "supportingInfo";
        existingTimer.fontSize = Math.max(Number(existingTimer.fontSize ?? 0), 21);
        continue;
      }
      elements.push({
        id,
        name: `Court ${number} elapsed time`,
        type: "match-timer",
        x: x + width * 0.64,
        y: y + height * 0.12,
        width: width * 0.30,
        height: height * 0.18,
        zIndex: 20 + number,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        protected: true,
        fontElement: "supportingInfo",
        fontWeight: 400,
        fontSize: 21,
        textAlign: "right",
        color: "#F4F2EC",
        background: "transparent",
        borderColor: "transparent",
        borderWidth: 0,
        borderRadius: 0,
        assetId: null,
      });
    }
    return elements;
  }
  const elements = input.map((layer) => ({ ...layer })) as LayoutLayer[];
  const contentTop = 0.19;
  const contentHeight = 0.68;
  const contentWidth = 0.705;
  const left = 0.035;
  const gapX = 0.018;
  const gapY = 0.02;
  const courtBoxes = layout === "row"
    ? Array.from({ length: 4 }, (_, i) => ({ x: left + i * ((contentWidth + gapX) / 4), y: contentTop, width: (contentWidth - gapX * 3) / 4, height: contentHeight }))
    : layout === "column"
      ? Array.from({ length: 4 }, (_, i) => ({ x: left, y: contentTop + i * ((contentHeight + gapY) / 4), width: contentWidth, height: (contentHeight - gapY * 3) / 4 }))
      : Array.from({ length: 4 }, (_, i) => ({ x: left + (i % 2) * ((contentWidth + gapX) / 2), y: contentTop + Math.floor(i / 2) * ((contentHeight + gapY) / 2), width: (contentWidth - gapX) / 2, height: (contentHeight - gapY) / 2 }));

  const put = (id: string, patch: Partial<LayoutLayer>) => {
    const current = elements.find((layer) => layer.id === id);
    if (current) Object.assign(current, patch);
    else {
      const type = id === "display-clock" ? "display-clock" : id.startsWith("match-timer-") ? "match-timer" : "supporting-info";
      const name = id === "display-clock" ? "Venue clock" : id.startsWith("match-timer-") ? "Match elapsed time" : id;
      elements.push({ ...makeLayer(id, name, type, 0, 0, 0.01, 0.01, 1, 17, "#F4F2EC"), ...patch, id, name, type });
    }
  };

  put("header-band", { x: 0, y: 0, width: 1, height: 0.16, background: "#F4F2EC", borderColor: "transparent", borderWidth: 0 });
  put("footer-band", { x: 0, y: 0.91, width: 1, height: 0.09, background: "#151833", borderColor: "transparent", borderWidth: 0 });
  put("event-logo", { x: 0.035, y: 0.035, width: 0.072, height: 0.09, zIndex: 8 });
  put("event-title", { x: 0.125, y: 0.035, width: 0.52, height: 0.065, zIndex: 10, color: "#151833", fontSize: 48 });
  put("header", { x: 0.127, y: 0.105, width: 0.56, height: 0.035, zIndex: 11, color: "#6B707B", fontSize: 17 });
  put("footer", { x: 0.035, y: 0.925, width: 0.93, height: 0.045, zIndex: 50, color: "#F4F2EC", fontSize: 17 });

  courtBoxes.forEach((box, index) => {
    const number = index + 1;
    put(`court-${number}`, { ...box, zIndex: 2 + number, background: "#151833", borderColor: "#D6D4CE", borderWidth: 1, borderRadius: 13 });
    put(`court-name-${number}`, { x: box.x + box.width * 0.06, y: box.y + box.height * 0.12, width: box.width * 0.54, height: box.height * 0.18, zIndex: 20 + number, fontSize: 31 });
    put(`players-${number}`, { x: box.x + box.width * 0.06, y: box.y + box.height * 0.37, width: box.width * 0.84, height: box.height * 0.16, zIndex: 24 + number, fontSize: 25 });
    put(`scoreboard-${number}`, { x: box.x + box.width * 0.06, y: box.y + box.height * 0.54, width: box.width * 0.84, height: box.height * 0.24, zIndex: 28 + number, fontSize: 40 });
    put(`support-${number}`, { x: box.x + box.width * 0.06, y: box.y + box.height * 0.81, width: box.width * 0.84, height: box.height * 0.10, zIndex: 32 + number, fontSize: 17 });
      put(`match-timer-${number}`, { x: box.x + box.width * 0.64, y: box.y + box.height * 0.12, width: box.width * 0.30, height: box.height * 0.18, zIndex: 20 + number, fontWeight: 400, textAlign: "right", fontSize: 21, color: "#F4F2EC", visible: true, fontElement: "supportingInfo" });
  });

  put("display-clock", { x: 0.79, y: 0.045, width: 0.17, height: 0.075, zIndex: 12, fontElement: "header", fontWeight: 600, fontSize: 30, color: "#151833", textAlign: "right" });
  put("partner-panel", { ...makeLayer("partner-panel", "Partner panel", "partner-panel", 0.765, 0.19, 0.20, 0.68, 2, 16, "#F4F2EC", "#151833"), borderColor: "#D9D7D0", borderWidth: 1, borderRadius: 13 });
  put("partner-title", { ...makeLayer("partner-title", "Partner heading", "partner-title", 0.785, 0.215, 0.16, 0.055, 45, 22, "#F8F6F0"), fontElement: "header", fontWeight: 600 });
  put("sponsor-placeholder", { ...makeLayer("sponsor-placeholder", "Sponsor placeholder", "sponsor-placeholder", 0.785, 0.30, 0.16, 0.48, 44, 18, "#C9CAD3", "#202344", "center"), fontWeight: 400, borderColor: "#414464", borderWidth: 1, borderRadius: 10 });

  const sponsorLayers = elements.filter((layer) => layer.type === "sponsor");
  const sponsorHeight = Math.min(0.15, 0.42 / Math.max(1, sponsorIds.length));
  sponsorIds.forEach((id, index) => {
    put(`sponsor-${id}`, { x: 0.785, y: 0.31 + index * (sponsorHeight + 0.025), width: 0.16, height: sponsorHeight, zIndex: 46 + index });
  });
  for (const layer of sponsorLayers) {
    if (!sponsorIds.some((id) => layer.id === `sponsor-${id}`)) continue;
    layer.x = 0.785;
  }
  return elements as Array<Record<string, unknown>>;
}

export function upgradeTennisScoreboardLayout(input: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const layers = input.map((layer) => ({ ...layer }));
  for (let courtNumber = 1; courtNumber <= 4; courtNumber++) {
    const court = layers.find((layer) => layer.id === `court-${courtNumber}`);
    const players = layers.find((layer) => layer.id === `players-${courtNumber}`);
    const scoreboard = layers.find((layer) => layer.id === `scoreboard-${courtNumber}`);
    const support = layers.find((layer) => layer.id === `support-${courtNumber}`);
    if (!court || !players || !scoreboard) continue;
    const x = Number(court.x ?? 0);
    const y = Number(court.y ?? 0);
    const width = Number(court.width ?? 0);
    const height = Number(court.height ?? 0);
    const oldStackedLayout = Number(players.width) > width * 0.7 && Number(scoreboard.y) > Number(players.y);
    if (!oldStackedLayout) continue;
    Object.assign(players, {
      x: x + width * 0.06,
      y: y + height * 0.34,
      width: width * 0.45,
      height: height * 0.42,
      fontSize: Math.min(Number(players.fontSize ?? 25), 25),
    });
    Object.assign(scoreboard, {
      x: x + width * 0.53,
      y: y + height * 0.32,
      width: width * 0.42,
      height: height * 0.50,
      fontSize: Math.min(Number(scoreboard.fontSize ?? 40), 36),
    });
    if (support) Object.assign(support, { x: x + width * 0.06, y: y + height * 0.82, width: width * 0.88, height: height * 0.08 });
  }
  return layers;
}

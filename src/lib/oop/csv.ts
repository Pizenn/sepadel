import { TOURNAMENT_CATEGORIES, groupNames } from "@/lib/padel/categories";

export type OopCsvTeam = {
  key: string;
  category: string;
  groupName: string;
  teamName: string;
  playerOne: string;
  playerTwo: string;
};

export type OopCsvMatch = {
  sourceMatchId: string;
  matchNumber: number;
  courtNumber: number;
  courtOrder: number;
  date: string;
  timeInstruction: string;
  scheduledTime: string | null;
  category: string;
  groupName: string;
  teamA: OopCsvTeam;
  teamB: OopCsvTeam;
};

export type OopCsvPreview = {
  matches: OopCsvMatch[];
  teams: OopCsvTeam[];
  errors: string[];
  categoryCounts: { id: string; label: string; matches: number; teams: number }[];
};

export function validateOopSchedule(matches: OopCsvMatch[]) {
  const errors: string[] = [];
  const ids = new Set<string>();
  const numbers = new Set<number>();
  const orders = new Set<string>();
  const knownTime = /^(?:dimulai|not\s+before)\s+([01]?\d|2[0-3]):[0-5]\d$|^followed\s+by$/i;
  for (const match of matches) {
    if (!match.sourceMatchId || ids.has(match.sourceMatchId)) errors.push(`ID match kosong/duplikat: ${match.sourceMatchId || "tanpa ID"}.`);
    ids.add(match.sourceMatchId);
    if (!Number.isInteger(match.matchNumber) || match.matchNumber < 1 || numbers.has(match.matchNumber)) errors.push(`Nomor match tidak valid/duplikat (${match.sourceMatchId}).`);
    numbers.add(match.matchNumber);
    if (!Number.isInteger(match.courtNumber) || match.courtNumber < 1 || match.courtNumber > 4) errors.push(`Court tidak valid pada ${match.sourceMatchId}.`);
    if (!Number.isInteger(match.courtOrder) || match.courtOrder < 1) errors.push(`Urutan court tidak valid pada ${match.sourceMatchId}.`);
    const queueKey = `${match.courtNumber}:${match.courtOrder}`;
    if (orders.has(queueKey)) errors.push(`Urutan ${match.courtOrder} di Court ${match.courtNumber} terduplikasi.`);
    orders.add(queueKey);
    const dateIsValid = /^\d{4}-\d{2}-\d{2}$/.test(match.date)
      && !Number.isNaN(Date.parse(`${match.date}T00:00:00Z`))
      && new Date(`${match.date}T00:00:00Z`).toISOString().slice(0, 10) === match.date;
    if (!dateIsValid) errors.push(`Tanggal tidak valid pada ${match.sourceMatchId}.`);
    if (!knownTime.test(match.timeInstruction)) errors.push(`Instruksi waktu tidak dikenali pada ${match.sourceMatchId}: ${match.timeInstruction || "kosong"}.`);
  }
  return [...new Set(errors)].slice(0, 8);
}

const categoryAliases: Record<string, string> = {
  lower_bronze_mens: "lower_bronze_mens",
  lower_bronze_womens: "lower_bronze_womens",
  silver_x_bronze_mens: "mixta_mens",
  silver_x_bronze_womens: "mixta_womens",
  mixta_mens: "mixta_mens",
  mixta_womens: "mixta_womens",
};

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < source.length; i += 1) {
    const character = source[i];
    if (character === '"') {
      if (quoted && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error("CSV memiliki tanda kutip yang tidak berpasangan.");
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

const clean = (value: string | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
const normalized = (value: string) => clean(value).normalize("NFKC").toLocaleLowerCase("id-ID");

function normalizeGroup(value: string, fallback: string) {
  const group = clean(value).replace(/^group\s+/i, "").toUpperCase() || clean(fallback).replace(/^group\s+/i, "").toUpperCase();
  return /^[A-Z]$/.test(group) ? group : "";
}

export function prepareOopCsv(text: string): OopCsvPreview {
  const errors: string[] = [];
  let cells: string[][];
  try {
    cells = parseCsvRows(text);
  } catch (error) {
    return { matches: [], teams: [], errors: [error instanceof Error ? error.message : "CSV tidak dapat dibaca."], categoryCounts: [] };
  }
  if (cells.length < 2) return { matches: [], teams: [], errors: ["CSV belum berisi baris peserta."], categoryCounts: [] };
  if (cells.length > 5001) return { matches: [], teams: [], errors: ["CSV maksimal berisi 5.000 baris."], categoryCounts: [] };

  const headers = cells[0].map((header) => clean(header).toLowerCase());
  const required = ["category", "team_a_player_1", "team_a_player_2", "team_b_player_1", "team_b_player_2"];
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length) return { matches: [], teams: [], errors: [`Kolom CSV tidak ditemukan: ${missing.join(", ")}.`], categoryCounts: [] };
  const column = new Map(headers.map((header, index) => [header, index]));
  const value = (cellsRow: string[], key: string) => clean(cellsRow[column.get(key) ?? -1]);
  const teamsByKey = new Map<string, OopCsvTeam>();
  const matches: OopCsvMatch[] = [];
  const playerTeams = new Map<string, string>();

  for (let index = 1; index < cells.length; index += 1) {
    const rowNumber = index + 1;
    const row = cells[index];
    const rawCategory = value(row, "category").toLowerCase();
    const category = categoryAliases[rawCategory];
    const preset = TOURNAMENT_CATEGORIES.find((item) => item.id === category);
    const groupName = normalizeGroup(value(row, "group_code"), value(row, "group"));
    const sourceMatchId = value(row, "match_id");
    const matchNumber = Number(sourceMatchId.match(/(\d+)$/)?.[1]);
    const courtNumber = Number(value(row, "court_number") || value(row, "court").match(/\d+/)?.[0]);
    const courtOrder = Number(value(row, "match_order"));
    const date = value(row, "date");
    const timeInstruction = value(row, "schedule_time");
    const scheduledTimeMatch = timeInstruction.match(/^(?:dimulai|not\s+before)\s+(\d{1,2}:\d{2})$/i);
    const playerA1 = value(row, "team_a_player_1");
    const playerA2 = value(row, "team_a_player_2");
    const playerB1 = value(row, "team_b_player_1");
    const playerB2 = value(row, "team_b_player_2");

    if (!preset) errors.push(`Baris ${rowNumber}: kategori "${rawCategory || "kosong"}" tidak dikenal.`);
    if (preset && !groupNames(preset.groups).includes(groupName)) errors.push(`Baris ${rowNumber}: grup ${groupName || "tidak valid"} tidak sesuai kategori ${preset.label}.`);
    if (![playerA1, playerA2, playerB1, playerB2].every(Boolean)) errors.push(`Baris ${rowNumber}: nama empat pemain wajib diisi.`);
    if (normalized(playerA1) === normalized(playerA2) || normalized(playerB1) === normalized(playerB2)) errors.push(`Baris ${rowNumber}: pemain dalam satu tim harus berbeda.`);

    if (!preset || !groupName || ![playerA1, playerA2, playerB1, playerB2].every(Boolean)) continue;
    const normalizedCategory = preset.id;
    const makeTeam = (teamNameValue: string, playerOne: string, playerTwo: string): OopCsvTeam => {
      const playerKeys = [normalized(playerOne), normalized(playerTwo)].sort();
      const key = `${normalizedCategory}|${groupName}|${playerKeys.join("|")}`;
      const existing = teamsByKey.get(key);
      if (existing) return existing;
      const team: OopCsvTeam = {
        key,
        category: normalizedCategory,
        groupName,
        teamName: teamNameValue || `${playerOne} / ${playerTwo}`,
        playerOne,
        playerTwo,
      };
      teamsByKey.set(key, team);
      for (const playerName of [playerOne, playerTwo]) {
        const playerKey = `${normalizedCategory}|${normalized(playerName)}`;
        const previousTeam = playerTeams.get(playerKey);
        if (previousTeam && previousTeam !== key) errors.push(`Baris ${rowNumber}: pemain "${playerName}" terdaftar pada lebih dari satu tim di kategori ${preset.label}.`);
        playerTeams.set(playerKey, key);
      }
      return team;
    };
    const teamA = makeTeam(value(row, "team_a_name"), playerA1, playerA2);
    const teamB = makeTeam(value(row, "team_b_name"), playerB1, playerB2);
    if (teamA.key === teamB.key) errors.push(`Baris ${rowNumber}: tim A dan B tidak boleh sama.`);
    matches.push({
      sourceMatchId,
      matchNumber,
      courtNumber,
      courtOrder,
      date,
      timeInstruction,
      scheduledTime: scheduledTimeMatch?.[1] ?? null,
      category: normalizedCategory,
      groupName,
      teamA,
      teamB,
    });
  }

  const teams = [...teamsByKey.values()];
  const teamsPerCategory = new Map<string, Set<string>>();
  const teamsPerGroup = new Map<string, Set<string>>();
  for (const team of teams) {
    (teamsPerCategory.get(team.category) ?? (teamsPerCategory.set(team.category, new Set()), teamsPerCategory.get(team.category)!)).add(team.key);
    const groupKey = `${team.category}|${team.groupName}`;
    (teamsPerGroup.get(groupKey) ?? (teamsPerGroup.set(groupKey, new Set()), teamsPerGroup.get(groupKey)!)).add(team.key);
  }
  for (const preset of TOURNAMENT_CATEGORIES) {
    if ((teamsPerCategory.get(preset.id)?.size ?? 0) > preset.teams) errors.push(`${preset.label}: melebihi batas ${preset.teams} tim.`);
    for (const [groupKey, groupTeams] of teamsPerGroup) {
      if (groupKey.startsWith(`${preset.id}|`) && groupTeams.size > preset.teamsPerGroup) errors.push(`${preset.label} ${groupKey.split("|")[1]}: melebihi batas ${preset.teamsPerGroup} tim.`);
    }
  }

  const categoryCounts = TOURNAMENT_CATEGORIES.map((preset) => ({
    id: preset.id,
    label: preset.label,
    matches: matches.filter((match) => match.category === preset.id).length,
    teams: teams.filter((team) => team.category === preset.id).length,
  })).filter((item) => item.matches > 0);
  return { matches, teams, errors: [...new Set(errors)].slice(0, 30), categoryCounts };
}

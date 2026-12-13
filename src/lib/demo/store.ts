import "server-only";
import { DEMO_REFEREE_IDS, DEMO_USER_IDS } from "@/lib/demo/config";
import { createInitialScoreState, type MatchScoreState } from "@/lib/padel/scoring";
import type { ScoringRuleSettings } from "@/lib/padel/categories";

export type DemoTournament = {
  id: string;
  name: string;
  slug: string;
  location: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
  created_at: string;
  created_by: string;
};

export type DemoTournamentUser = {
  tournament_id: string;
  user_id: string;
  role: string;
  display_name: string;
  created_at: string;
};

export type DemoRefereeAccount = {
  id: string;
  full_name: string;
  email: string;
  password: string;
  is_active: boolean;
  created_at: string;
};

export type DemoPlayer = {
  id: string;
  tournament_id: string;
  full_name: string;
  category?: string | null;
  created_at: string;
};

export type DemoTeam = {
  id: string;
  tournament_id: string;
  team_name: string;
  category: string | null;
  group_name?: string | null;
  player_a_id?: string | null;
  player_b_id?: string | null;
};

export type DemoCourt = {
  id: string;
  tournament_id: string;
  court_number: number;
  court_name: string | null;
  assigned_referee: string | null;
  is_active: boolean;
};

export type MatchTiming = {
  startedAtMs: number | null;
  accumulatedMs: number;
  isRunning: boolean;
  endedAtMs: number | null;
};

export type DemoMatch = {
  id: string;
  tournament_id: string;
  round_name: string | null;
  match_number: number | null;
  category?: string | null;
  group_name?: string | null;
  stage?: string | null;
  external_match_id?: string | null;
  schedule_note?: string | null;
  status: string;
  court_id: string | null;
  assigned_referee_id?: string | null;
  court_order?: number;
  referee_id_at_start?: string | null;
  referee_name_at_start?: string | null;
  scheduled_at?: string | null;
  team_a_name: string;
  team_b_name: string;
  winner_team: string | null;
  score: MatchScoreState;
  timing: MatchTiming;
  bracket_round_index?: number | null;
  bracket_slot_index?: number | null;
  next_match_id?: string | null;
  next_match_side?: "A" | "B" | null;
  placeholder_a?: string | null;
  placeholder_b?: string | null;
};

export type DemoAuditLog = {
  id: string;
  tournament_id: string;
  actor_role: string;
  action: string;
  detail: string;
  created_at: string;
};

export type DemoStore = {
  tournaments: DemoTournament[];
  tournamentUsers: DemoTournamentUser[];
  refereeAccounts: DemoRefereeAccount[];
  players: DemoPlayer[];
  teams: DemoTeam[];
  courts: DemoCourt[];
  matches: DemoMatch[];
  scoringRules: Record<string, Record<string, ScoringRuleSettings>>;
  brandingConfigs: Record<string, string>;
  auditLogs: DemoAuditLog[];
};

const T1_ID = "11111111-1111-4111-a111-111111111101";
const T2_ID = "22222222-2222-4222-a222-222222222202";

const C1_ID = "c1111111-1111-4111-a111-111111111101";
const C2_ID = "c2222222-2222-4222-a222-222222222202";
const C3_ID = "c3333333-3333-4333-a333-333333333303";
const C4_ID = "c4444444-4444-4444-a444-444444444404";
const C5_ID = "c5555555-5555-4555-a555-555555555505";
const C6_ID = "c6666666-6666-4666-a666-666666666606";
const C7_ID = "c7777777-7777-4777-a777-777777777707";

const M1_ID = "m1111111-1111-4111-a111-111111111101";
const M2_ID = "m2222222-2222-4222-a222-222222222202";
const M3_ID = "m3333333-3333-4333-a333-333333333303";
const M4_ID = "m4444444-4444-4444-a444-444444444404";
const M5_ID = "m5555555-5555-4555-a555-555555555505";
const M6_ID = "m6666666-6666-4666-a666-666666666606";
const M7_ID = "m7777777-7777-4777-a777-777777777707";

function createSeedStore(): DemoStore {
  // Seed data must be deterministic during Next.js prerendering. These timestamps
  // describe fixture records and do not need to reflect the current request time.
  const now = "2026-12-11T00:00:00.000Z";
  const nowMs = Date.parse(now);

  const refereeAccounts: DemoRefereeAccount[] = [
    {
      id: DEMO_REFEREE_IDS.ref1,
      full_name: "Budi Santoso",
      email: "budi.wasit@sepadel.demo",
      password: "wasit123",
      is_active: true,
      created_at: now,
    },
    {
      id: DEMO_REFEREE_IDS.ref2,
      full_name: "Sari Wijaya",
      email: "sari.wasit@sepadel.demo",
      password: "wasit123",
      is_active: true,
      created_at: now,
    },
    {
      id: DEMO_REFEREE_IDS.ref3,
      full_name: "Tono Kusuma",
      email: "tono.wasit@sepadel.demo",
      password: "wasit123",
      is_active: true,
      created_at: now,
    },
    {
      id: DEMO_REFEREE_IDS.ref4,
      full_name: "Dina Lestari",
      email: "dina.wasit@sepadel.demo",
      password: "wasit123",
      is_active: true,
      created_at: now,
    },
  ];

  return {
    tournaments: [
      {
        id: T1_ID,
        name: "SEPADEL Jakarta Open 2026",
        slug: "sepadel-jakarta-open-2026",
        location: "Kemang Padel Club, Jakarta",
        start_date: "2026-12-10",
        end_date: "2026-12-12",
        status: "live",
        created_at: "2026-12-01T08:00:00.000Z",
        created_by: DEMO_USER_IDS.super_admin,
      },
      {
        id: T2_ID,
        name: "SEPADEL Bali Invitational",
        slug: "sepadel-bali-invitational",
        location: "Uluwatu Padel Resort, Bali",
        start_date: "2026-12-20",
        end_date: "2026-12-22",
        status: "scheduled",
        created_at: "2026-12-05T10:00:00.000Z",
        created_by: DEMO_USER_IDS.super_admin,
      },
    ],
    refereeAccounts,
    tournamentUsers: [
      {
        tournament_id: T1_ID,
        user_id: DEMO_USER_IDS.operator,
        role: "operator",
        display_name: "Operator Jakarta",
        created_at: now,
      },
      {
        tournament_id: T1_ID,
        user_id: DEMO_USER_IDS.tournament_operator,
        role: "tournament_operator",
        display_name: "Tournament Ops Jakarta",
        created_at: now,
      },
      ...refereeAccounts.map((ref) => ({
        tournament_id: T1_ID,
        user_id: ref.id,
        role: "referee",
        display_name: ref.full_name,
        created_at: now,
      })),
      {
        tournament_id: T2_ID,
        user_id: DEMO_REFEREE_IDS.ref1,
        role: "referee",
        display_name: "Budi Santoso",
        created_at: now,
      },
    ],
    players: [
      { id: "p1", tournament_id: T1_ID, full_name: "Rafi Pratama", category: "men_open", created_at: now },
      { id: "p2", tournament_id: T1_ID, full_name: "Dimas Aditya", category: "men_open", created_at: now },
      { id: "p3", tournament_id: T1_ID, full_name: "Bima Santoso", category: "men_open", created_at: now },
      { id: "p4", tournament_id: T1_ID, full_name: "Kevin Wijaya", category: "men_open", created_at: now },
      { id: "p5", tournament_id: T1_ID, full_name: "Andi Saputra", category: "men_open", created_at: now },
      { id: "p6", tournament_id: T1_ID, full_name: "Reza Mahendra", category: "men_open", created_at: now },
      { id: "p7", tournament_id: T1_ID, full_name: "Fajar Nugroho", category: "men_open", created_at: now },
      { id: "p8", tournament_id: T1_ID, full_name: "Galih Kusuma", category: "men_open", created_at: now },
      { id: "p9", tournament_id: T1_ID, full_name: "Rio Gunawan", category: "men_open", created_at: now },
      { id: "p10", tournament_id: T1_ID, full_name: "Arif Rahman", category: "men_open", created_at: now },
      { id: "p11", tournament_id: T1_ID, full_name: "Dito Permana", category: "men_open", created_at: now },
      { id: "p12", tournament_id: T1_ID, full_name: "Yoga Pratama", category: "men_open", created_at: now },
      { id: "p13", tournament_id: T2_ID, full_name: "Bagas Putra", category: "mixed_open", created_at: now },
      { id: "p14", tournament_id: T2_ID, full_name: "Hendra Gunawan", category: "mixed_open", created_at: now },
    ],
    teams: [
      { id: "t1", tournament_id: T1_ID, team_name: "Team Alpha (Rafi / Dimas)", category: "men_open", player_a_id: "p1", player_b_id: "p2" },
      { id: "t2", tournament_id: T1_ID, team_name: "Net Masters (Fajar / Galih)", category: "men_open", player_a_id: "p7", player_b_id: "p8" },
      { id: "t3", tournament_id: T1_ID, team_name: "Padel Kings (Bima / Kevin)", category: "men_open", player_a_id: "p3", player_b_id: "p4" },
      { id: "t4", tournament_id: T1_ID, team_name: "Bali Breakers (Bagas / Hendra)", category: "men_open", player_a_id: null, player_b_id: null },
      { id: "t5", tournament_id: T1_ID, team_name: "Jakarta Smash (Andi / Reza)", category: "men_open", player_a_id: "p5", player_b_id: "p6" },
      { id: "t6", tournament_id: T1_ID, team_name: "Kemang Aces (Rio / Arif)", category: "men_open", player_a_id: "p9", player_b_id: "p10" },
      { id: "t7", tournament_id: T1_ID, team_name: "Senopati Stars (Dito / Yoga)", category: "men_open", player_a_id: "p11", player_b_id: "p12" },
      { id: "t8", tournament_id: T1_ID, team_name: "SCBD Club (Reno / Ivan)", category: "men_open", player_a_id: null, player_b_id: null },
      { id: "t9", tournament_id: T2_ID, team_name: "Uluwatu Rebels (Bagas / Hendra)", category: "mixed_open", player_a_id: "p13", player_b_id: "p14" },
    ],
    courts: [
      {
        id: C1_ID,
        tournament_id: T1_ID,
        court_number: 1,
        court_name: "Court 1 · Center Court",
        assigned_referee: DEMO_REFEREE_IDS.ref1,
        is_active: true,
      },
      {
        id: C2_ID,
        tournament_id: T1_ID,
        court_number: 2,
        court_name: "Court 2 · Arena East",
        assigned_referee: DEMO_REFEREE_IDS.ref2,
        is_active: true,
      },
      {
        id: C3_ID,
        tournament_id: T1_ID,
        court_number: 3,
        court_name: "Court 3 · Glass Court",
        assigned_referee: DEMO_REFEREE_IDS.ref3,
        is_active: true,
      },
      {
        id: C4_ID,
        tournament_id: T1_ID,
        court_number: 4,
        court_name: "Court 4 · North Lounge",
        assigned_referee: DEMO_REFEREE_IDS.ref4,
        is_active: true,
      },
      {
        id: C5_ID,
        tournament_id: T1_ID,
        court_number: 5,
        court_name: "Court 5 · South Deck",
        assigned_referee: null,
        is_active: true,
      },
      {
        id: C6_ID,
        tournament_id: T1_ID,
        court_number: 6,
        court_name: "Court 6 · VIP Pavilion",
        assigned_referee: null,
        is_active: true,
      },
      {
        id: C7_ID,
        tournament_id: T2_ID,
        court_number: 1,
        court_name: "Court 1 · Ocean View",
        assigned_referee: DEMO_REFEREE_IDS.ref1,
        is_active: true,
      },
    ],
    matches: [
      // 8-Team Maindraw Bracket (4 Quarterfinals -> 2 Semifinals -> 1 Final)
      {
        id: M1_ID,
        tournament_id: T1_ID,
        round_name: "Quarterfinal",
        match_number: 1,
        category: "Men's Open",
        status: "completed",
        court_id: C1_ID,
        team_a_name: "Team Alpha (Rafi / Dimas)",
        team_b_name: "Net Masters (Fajar / Galih)",
        winner_team: "Team Alpha (Rafi / Dimas)",
        score: createInitialScoreState({
          scoringMode: "golden_point",
          setsToWin: 2,
          sets: [
            { a: 6, b: 4 },
            { a: 6, b: 3 },
          ],
          winner: "A",
          winReason: "normal",
        }),
        timing: {
          startedAtMs: null,
          accumulatedMs: 52 * 60 * 1000,
          isRunning: false,
          endedAtMs: nowMs - 30 * 60 * 1000,
        },
        bracket_round_index: 0,
        bracket_slot_index: 0,
        next_match_id: M5_ID,
        next_match_side: "A",
      },
      {
        id: M2_ID,
        tournament_id: T1_ID,
        round_name: "Quarterfinal",
        match_number: 2,
        category: "Men's Open",
        status: "live",
        court_id: C1_ID,
        team_a_name: "Padel Kings (Bima / Kevin)",
        team_b_name: "Bali Breakers (Bagas / Hendra)",
        winner_team: null,
        score: createInitialScoreState({
          scoringMode: "golden_point",
          setsToWin: 2,
          sets: [{ a: 6, b: 4 }],
          currentSetGames: { a: 5, b: 1 },
          currentGamePoints: { a: 1, b: 1 }, // 15 - 15
          serving: "A",
        }),
        timing: {
          startedAtMs: nowMs - 18 * 60 * 1000,
          accumulatedMs: 0,
          isRunning: true,
          endedAtMs: null,
        },
        bracket_round_index: 0,
        bracket_slot_index: 1,
        next_match_id: M5_ID,
        next_match_side: "B",
      },
      {
        id: M3_ID,
        tournament_id: T1_ID,
        round_name: "Quarterfinal",
        match_number: 3,
        category: "Men's Open",
        status: "live",
        court_id: C2_ID,
        team_a_name: "Jakarta Smash (Andi / Reza)",
        team_b_name: "Kemang Aces (Rio / Arif)",
        winner_team: null,
        score: createInitialScoreState({
          scoringMode: "advantage",
          setsToWin: 2,
          sets: [],
          currentSetGames: { a: 5, b: 4 },
          currentGamePoints: { a: 3, b: 3 }, // Deuce (40-40)
          serving: "B",
        }),
        timing: {
          startedAtMs: nowMs - 11 * 60 * 1000,
          accumulatedMs: 0,
          isRunning: true,
          endedAtMs: null,
        },
        bracket_round_index: 0,
        bracket_slot_index: 2,
        next_match_id: M6_ID,
        next_match_side: "A",
      },
      {
        id: M4_ID,
        tournament_id: T1_ID,
        round_name: "Quarterfinal",
        match_number: 4,
        category: "Men's Open",
        status: "scheduled",
        court_id: C3_ID,
        team_a_name: "Senopati Stars (Dito / Yoga)",
        team_b_name: "SCBD Club (Reno / Ivan)",
        winner_team: null,
        score: createInitialScoreState({
          scoringMode: "golden_point",
          setsToWin: 2,
        }),
        timing: {
          startedAtMs: null,
          accumulatedMs: 0,
          isRunning: false,
          endedAtMs: null,
        },
        bracket_round_index: 0,
        bracket_slot_index: 3,
        next_match_id: M6_ID,
        next_match_side: "B",
      },
      {
        id: M5_ID,
        tournament_id: T1_ID,
        round_name: "Semifinal",
        match_number: 5,
        category: "Men's Open",
        status: "scheduled",
        court_id: C4_ID,
        team_a_name: "Team Alpha (Rafi / Dimas)",
        team_b_name: "TBD (Winner QF #2)",
        placeholder_a: "TBD (Winner QF #1)",
        placeholder_b: "TBD (Winner QF #2)",
        winner_team: null,
        score: createInitialScoreState({
          scoringMode: "golden_point",
          setsToWin: 2,
        }),
        timing: {
          startedAtMs: null,
          accumulatedMs: 0,
          isRunning: false,
          endedAtMs: null,
        },
        bracket_round_index: 1,
        bracket_slot_index: 0,
        next_match_id: M7_ID,
        next_match_side: "A",
      },
      {
        id: M6_ID,
        tournament_id: T1_ID,
        round_name: "Semifinal",
        match_number: 6,
        category: "Men's Open",
        status: "scheduled",
        court_id: C5_ID,
        team_a_name: "TBD (Winner QF #3)",
        team_b_name: "TBD (Winner QF #4)",
        placeholder_a: "TBD (Winner QF #3)",
        placeholder_b: "TBD (Winner QF #4)",
        winner_team: null,
        score: createInitialScoreState({
          scoringMode: "golden_point",
          setsToWin: 2,
        }),
        timing: {
          startedAtMs: null,
          accumulatedMs: 0,
          isRunning: false,
          endedAtMs: null,
        },
        bracket_round_index: 1,
        bracket_slot_index: 1,
        next_match_id: M7_ID,
        next_match_side: "B",
      },
      {
        id: M7_ID,
        tournament_id: T1_ID,
        round_name: "Final",
        match_number: 7,
        category: "Men's Open",
        status: "scheduled",
        court_id: C6_ID,
        team_a_name: "TBD (Winner SF #5)",
        team_b_name: "TBD (Winner SF #6)",
        placeholder_a: "TBD (Winner SF #5)",
        placeholder_b: "TBD (Winner SF #6)",
        winner_team: null,
        score: createInitialScoreState({
          scoringMode: "golden_point",
          setsToWin: 2,
        }),
        timing: {
          startedAtMs: null,
          accumulatedMs: 0,
          isRunning: false,
          endedAtMs: null,
        },
        bracket_round_index: 2,
        bracket_slot_index: 0,
        next_match_id: null,
        next_match_side: null,
      },
    ],
    scoringRules: {},
    brandingConfigs: {},
    auditLogs: [
      {
        id: "log-1",
        tournament_id: T1_ID,
        actor_role: "super_admin",
        action: "BRACKET_ACTIVE",
        detail: "Maindraw 8 Tim aktif. Team Alpha otomatis melaju ke Semifinal #5.",
        created_at: now,
      },
    ],
  };
}

const globalForDemo = globalThis as typeof globalThis & {
  __sepadelDemoStore?: DemoStore;
};

export function getDemoStore(): DemoStore {
  if (!globalForDemo.__sepadelDemoStore) {
    globalForDemo.__sepadelDemoStore = createSeedStore();
  }
  return globalForDemo.__sepadelDemoStore;
}

export function resetDemoStore(): DemoStore {
  globalForDemo.__sepadelDemoStore = createSeedStore();
  return globalForDemo.__sepadelDemoStore;
}

export function addDemoAuditLog(tournamentId: string, actorRole: string, action: string, detail: string) {
  const store = getDemoStore();
  store.auditLogs.unshift({
    id: crypto.randomUUID(),
    tournament_id: tournamentId,
    actor_role: actorRole,
    action,
    detail,
    created_at: new Date().toISOString(),
  });
  if (store.auditLogs.length > 100) {
    store.auditLogs.length = 100;
  }
}

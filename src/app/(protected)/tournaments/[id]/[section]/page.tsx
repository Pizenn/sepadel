import { Suspense } from "react";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/app-shell";
import { getTournamentAccess } from "@/lib/auth/tournaments";
import { getDemoStore } from "@/lib/demo/store";
import { calculateStandings, createInitialScoreState, normalizeScoreState, type MatchScoreState } from "@/lib/padel/scoring";
import { normalizeMatchScoreState, TOURNAMENT_CATEGORIES } from "@/lib/padel/categories";
import { buildBracketNodeMatches } from "@/lib/padel/bracket";
import { readLiveDisplayMatchIds } from "@/lib/live-display/display-selection";
import { TournamentStandingsBracketPanel, type MatchHistoryEntry } from "@/components/tournament-standings-bracket-panel";
import { BracketGeneratorForm } from "@/components/bracket-generator-form";
import { TournamentScoringRulesForm, type SavedTournamentScoringRule } from "@/components/tournament-scoring-rules-form";
import {
  deleteCourtAction,
  deleteTeamAction,
  deleteTournamentRefereeAction,
  toggleCourtActiveAction,
} from "@/app/actions/tournaments";
import {
  AddCourtForm,
  AssignCourtRefereeForm,
  AddRefereeForm,
  AddTeamForm,
  CreateRefereeAccountForm,
  ScheduleMatchForm,
} from "@/components/tournament-section-forms";
import { MatchScoringConsole, type ScoringMatchItem } from "@/components/match-scoring-console";
import { OopScheduleImportForm } from "@/components/oop-schedule-import-form";
import { OopScheduleGeneratorForm } from "@/components/oop-schedule-generator-form";
import type { GroupStageStandingGroup } from "@/components/group-stage-standings";

export const instant = false;

const sectionKeys = ["teams", "matches", "courts", "referees", "standings-bracket"] as const;
type SectionKey = (typeof sectionKeys)[number];
type Row = Record<string, string | number | boolean | null>;

const sectionInfo: Record<SectionKey, { title: string; description: string }> = {
  teams: { title: "Teams", description: "Kelola pasangan/tim peserta dan kategori pertandingan." },
  matches: { title: "Matches & Scoring", description: "Atur urutan, court, wasit, dan waktu pertandingan." },
  courts: { title: "Courts", description: "Konfigurasi lapangan, status aktif, dan penugasan wasit." },
  referees: { title: "Referees", description: "Daftar wasit yang ditugaskan pada turnamen ini." },
  "standings-bracket": { title: "Standings / Bracket", description: "Klasemen sementara dan ringkasan hasil babak gugur." },
};

export default function TournamentSectionPage({
  params,
}: {
  params: Promise<{ id: string; section: string }>;
}) {
  return (
    <Suspense fallback={<div className="workspace-loading" role="status">Memuat data turnamen…</div>}>
      <TournamentSectionContent params={params} />
    </Suspense>
  );
}

async function TournamentSectionContent({
  params,
}: {
  params: Promise<{ id: string; section: string }>;
}) {
  await io();
  const { id, section } = await params;
  if (!sectionKeys.includes(section as SectionKey)) notFound();
  const sectionKey = section as SectionKey;
  const { profile, tournament, supabase, isDemo } = await getTournamentAccess(id);
  const isSuperAdmin = profile.role === "super_admin";
  const { title, description } = sectionInfo[sectionKey];

  let rows: Row[] = [];
  let errorText: string | null = null;
let refereeOptions: { id: string; full_name: string }[] = [];
let courtReferees: { user_id: string; label: string }[] = [];
let courtsWithBusyReferee = new Set<string>();

  if (isDemo) {
    const store = getDemoStore();
    const tournamentCourts = store.courts.filter((c) => c.tournament_id === id);
    const tournamentTeams = store.teams.filter((t) => t.tournament_id === id);
    const tournamentReferees = store.tournamentUsers.filter(
      (u) => u.tournament_id === id && u.role === "referee",
    );
    const assignedRefereeIds = new Set(tournamentReferees.map((referee) => referee.user_id));
    refereeOptions = store.refereeAccounts
      .filter((referee) => referee.is_active && !assignedRefereeIds.has(referee.id))
      .map((referee) => ({ id: referee.id, full_name: referee.full_name }));

    if (sectionKey === "teams") {
      return (
        <>
          <div className="workspace-section-heading">
            <div><span className="section-overline">TOURNAMENT DATA</span><h2>{title}</h2><p>{description}</p></div>
          </div>
          <OopScheduleImportForm tournamentId={id} />
          <AddTeamForm tournamentId={id} />
          {tournamentTeams.length === 0 ? (
            <EmptyState icon="▦" title="Belum ada tim" description="Tambahkan pasangan tim untuk memulai penjadwalan match." />
          ) : (
            <div className="workspace-record-list">
              {tournamentTeams.map((t) => (
                <article className="workspace-record" key={t.id}>
                  <div><b>{t.team_name}</b></div>
                  <div className="record-actions">
                    <span>{t.category ?? "Category not set"} · Grup {t.group_name ?? "belum ditentukan"}</span>
                    <form action={deleteTeamAction}>
                      <input type="hidden" name="tournament_id" value={id} />
                      <input type="hidden" name="team_id" value={t.id} />
                      <button type="submit" className="mini-danger-btn">Hapus</button>
                    </form>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      );
    }

    if (sectionKey === "courts") {
      const nextNum = tournamentCourts.reduce((max, c) => Math.max(max, c.court_number), 0) + 1;
      return (
        <>
          <div className="workspace-section-heading">
            <div><span className="section-overline">TOURNAMENT DATA</span><h2>{title}</h2><p>{description}</p></div>
          </div>
          <AddCourtForm tournamentId={id} nextCourtNumber={nextNum} />
          {tournamentCourts.length === 0 ? (
            <EmptyState icon="▤" title="Belum ada court" description="Tambahkan court untuk turnamen ini." />
          ) : (
            <div className="workspace-record-list">
              {tournamentCourts.map((c) => (
                <article className="workspace-record" key={c.id}>
                  <div>
                    <b>{c.court_name ?? `Court ${c.court_number}`}</b>
                    <small className="record-sub">Court #{c.court_number}</small>
                  </div>
                  <div className="record-actions">
                    <AssignCourtRefereeForm
                      tournamentId={id}
                      courtId={c.id}
                      courtLabel={c.court_name ?? `Court ${c.court_number}`}
                      assignedRefereeId={c.assigned_referee}
                      referees={tournamentReferees.map((r) => ({ user_id: r.user_id, label: r.display_name }))}
                    />
                    <form action={toggleCourtActiveAction}>
                      <input type="hidden" name="tournament_id" value={id} />
                      <input type="hidden" name="court_id" value={c.id} />
                      <input type="hidden" name="is_active" value={String(!c.is_active)} />
                      <button type="submit" className={`mini-btn ${c.is_active ? "active" : ""}`}>
                        {c.is_active ? "Active ✓" : "Inactive"}
                      </button>
                    </form>
                    {isSuperAdmin || profile.role === "operator" || profile.role === "tournament_operator" ? (
                      <form action={deleteCourtAction}>
                        <input type="hidden" name="tournament_id" value={id} />
                        <input type="hidden" name="court_id" value={c.id} />
                        <button type="submit" className="mini-danger-btn">Hapus</button>
                      </form>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      );
    }

    if (sectionKey === "referees") {
      return (
        <>
          <div className="workspace-section-heading">
            <div><span className="section-overline">TOURNAMENT DATA</span><h2>{title}</h2><p>{description}</p></div>
          </div>
          {isSuperAdmin && <CreateRefereeAccountForm />}
          <AddRefereeForm tournamentId={id} referees={refereeOptions} />
          {tournamentReferees.length === 0 ? (
            <EmptyState icon="♙" title="Belum ada wasit" description="Tugaskan wasit untuk turnamen ini." />
          ) : (
            <div className="workspace-record-list">
              {tournamentReferees.map((r) => (
                <article className="workspace-record" key={r.user_id}>
                  <div>
                    <b>{r.display_name}</b>
                    <small className="record-sub">ID: {r.user_id.slice(0, 8)}…</small>
                  </div>
                  <div className="record-actions">
                    <span>Assigned referee</span>
                    <form action={deleteTournamentRefereeAction}>
                      <input type="hidden" name="tournament_id" value={id} />
                      <input type="hidden" name="user_id" value={r.user_id} />
                      <button type="submit" className="mini-danger-btn">Hapus</button>
                    </form>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      );
    }

    if (sectionKey === "matches") {
      const tournamentMatches = store.matches.filter((m) => m.tournament_id === id);
      const courtMap = new Map(tournamentCourts.map((c) => [c.id, c.court_name ?? `Court ${c.court_number}`]));
      const refereeMap = new Map(store.refereeAccounts.map((referee) => [referee.id, referee.full_name]));
      const nextCourtOrderById = Object.fromEntries(tournamentCourts.map((court) => [
        court.id,
        Math.max(0, ...tournamentMatches.filter((match) => match.court_id === court.id).map((match) => Number(match.court_order ?? 0))) + 1,
      ]));
      const scoringMatches: ScoringMatchItem[] = tournamentMatches.map((m) => {
        const teamA = store.teams.find((team) => team.tournament_id === id && team.team_name === m.team_a_name);
        return {
        id: m.id,
        tournament_id: m.tournament_id,
        round_name: m.round_name,
        match_number: m.match_number,
        stage: m.stage ?? null,
        bracket_round_index: m.bracket_round_index ?? null,
        status: m.status,
        court_id: m.court_id,
        court_label: (m.court_id && courtMap.get(m.court_id)) || "Belum ada court",
        referee_label: m.court_id ? (() => { const court = tournamentCourts.find((item) => item.id === m.court_id); return court?.assigned_referee ? refereeMap.get(court.assigned_referee) ?? null : null; })() : null,
        category: teamA?.category ?? null,
        group_name: m.group_name ?? null,
        schedule_note: m.schedule_note ?? null,
        participant_format: teamA?.player_a_id && !teamA.player_b_id ? "solo" : "team",
        scheduled_at: m.scheduled_at ?? null,
        team_a_name: m.team_a_name,
        team_b_name: m.team_b_name,
        winner_team: m.winner_team,
        score: normalizeMatchScoreState(m.score, teamA?.category ?? m.category ?? null, m.round_name),
        timing: m.timing,
        };
      });

      return (
        <>
          <div className="workspace-section-heading">
            <div><span className="section-overline">MATCHES & SCORING</span><h2>{title}</h2><p>{description}</p></div>
          </div>
          <section className="manual-match-panel">
            <div className="manual-match-heading"><div><span className="section-overline">CUSTOM MATCH</span><h3>Buat match manual</h3><p>Pilih lawan dari daftar pemain, lalu tentukan babak, court, wasit, dan urutannya.</p></div></div>
            <ScheduleMatchForm
              tournamentId={id}
              nextMatchNumber={Math.max(0, ...tournamentMatches.map((match) => Number(match.match_number ?? 0))) + 1}
              nextCourtOrderById={nextCourtOrderById}
              courts={tournamentCourts.filter((court) => court.is_active)}
              referees={store.refereeAccounts.filter((referee) => referee.is_active && (assignedRefereeIds.has(referee.id) || tournamentCourts.some((court) => court.assigned_referee === referee.id))).map((referee) => ({ id: referee.id, full_name: referee.full_name }))}
              teams={tournamentTeams.map((team) => ({
                ...team,
                player_names: [team.player_a_id, team.player_b_id].map((playerId) => store.players.find((player) => player.id === playerId)?.full_name).filter(Boolean).join(" / "),
              }))}
              isDemo
            />
          </section>
          <TournamentScoringRulesForm
            tournamentId={id}
            categories={TOURNAMENT_CATEGORIES.map(({ id: categoryId, label }) => ({ id: categoryId, label }))}
            savedRules={Object.entries(store.scoringRules[id] ?? {}).map(([key, config]) => {
              const [category, stage] = key.split("::");
              return { category, stage: stage as SavedTournamentScoringRule["stage"], config };
            })}
          />
          <OopScheduleGeneratorForm tournamentId={id} />
          <MatchScoringConsole
            matches={scoringMatches}
            courts={tournamentCourts.map((c) => ({
              id: c.id,
              tournament_id: c.tournament_id,
              label: c.court_name ?? `Court ${c.court_number}`,
            }))}
            isDemo={true}
            canDeleteMatch={["super_admin", "operator", "tournament_operator"].includes(profile.role)}
            readOnly
          />
        </>
      );
    }

    // standings-bracket (Demo Mode)
    const tournamentMatches = store.matches.filter((m) => m.tournament_id === id);
    const courtMap = new Map(tournamentCourts.map((c) => [c.id, c.court_name ?? `Court ${c.court_number}`]));
      const refereeByCourt = new Map(tournamentCourts.flatMap((court) => {
        const referee = store.refereeAccounts.find((item) => item.id === court.assigned_referee);
        return referee ? [[court.id, referee.full_name] as [string, string]] : [];
      }));
      const bracketMatches = buildBracketNodeMatches(tournamentMatches.map((match) => ({ ...match,
        score: normalizeMatchScoreState(match.score, match.category ?? null, match.round_name),
        assigned_referee_id: match.assigned_referee_id ?? null,
        court_order: match.court_order ?? null,
      })), courtMap, refereeByCourt);
    const demoGroupStandings: GroupStageStandingGroup[] = [...new Set(tournamentTeams.filter((team) => team.group_name).map((team) => `${team.category ?? "__uncategorized__"}|${team.group_name}`))]
      .sort()
      .map((key) => {
        const [category, groupName] = key.split("|");
        const groupTeams = tournamentTeams.filter((team) => (team.category ?? "__uncategorized__") === category && team.group_name === groupName);
        const groupMatches = tournamentMatches.filter((match) => match.stage === "group" && match.group_name === groupName && (match.category ?? "__uncategorized__") === category);
        return {
          category,
          groupName,
          standings: calculateStandings(groupTeams, groupMatches.map((match) => ({
            status: match.status,
            team_a_name: match.team_a_name,
            team_b_name: match.team_b_name,
            winner_team: match.winner_team,
            score: normalizeMatchScoreState(match.score, match.category ?? null, "group"),
          }))),
          matches: groupMatches.map((match) => ({
            id: match.id,
            matchNumber: match.match_number,
            status: match.status,
            teamA: match.team_a_name,
            teamB: match.team_b_name,
            score: normalizeMatchScoreState(match.score, match.category ?? null, "group"),
          })),
        };
      });

    return (
      <>
        <div className="workspace-section-heading">
          <div><span className="section-overline">LIVE BRACKET & STANDINGS</span><h2>{title}</h2><p>{description}</p></div>
        </div>

        <TournamentStandingsBracketPanel
          tournamentId={id}
          groups={demoGroupStandings}
          bracketMatches={bracketMatches}
          history={tournamentMatches.filter((match) => match.status === "completed" && match.winner_team).map((match): MatchHistoryEntry => ({
            id: match.id, number: match.match_number, category: match.category ?? "Tanpa kategori", round: match.round_name ?? "Match",
            teamA: match.team_a_name || "Tim A", teamB: match.team_b_name || "Tim B", winner: match.winner_team!,
            score: match.score.sets.length ? match.score.sets.map((set) => `${set.a}-${set.b}`).join(", ") : `${match.score.currentSetGames.a}-${match.score.currentSetGames.b}`,
            court: courtMap.get(match.court_id ?? "") ?? "Court belum ditentukan",
          }))}
          canManage={profile.role !== "referee"}
          title={`${tournament.name} · Maindraw Bracket`}
          scheduleCourts={tournamentCourts.filter((court) => court.is_active).map((court) => ({ id: court.id, name: court.court_name ?? `Court ${court.court_number}` }))}
          scheduleReferees={store.refereeAccounts.filter((referee) => referee.is_active && assignedRefereeIds.has(referee.id)).map((referee) => ({ id: referee.id, name: referee.full_name }))}
          knockoutTools={<BracketGeneratorForm tournamentId={id} teams={tournamentTeams} courts={tournamentCourts.filter((court) => court.is_active && court.assigned_referee && store.refereeAccounts.some((referee) => referee.id === court.assigned_referee && referee.is_active)).map((court) => ({
            id: court.id, court_number: court.court_number, court_name: court.court_name ?? `Court ${court.court_number}`,
            referee_name: store.refereeAccounts.find((referee) => referee.id === court.assigned_referee)?.full_name ?? "Wasit",
          }))} />}
        />
      </>
    );
  }

  // Supabase Mode
  if (!supabase) notFound();

  if (sectionKey === "teams") {
    const result = await supabase
      .from("teams")
      .select("id, team_name, category, group_name, player_a:players!teams_player_a_id_fkey(full_name), player_b:players!teams_player_b_id_fkey(full_name)")
      .eq("tournament_id", id)
      .order("category", { ascending: true })
      .order("group_name", { ascending: true })
      .order("team_name", { ascending: true });
    rows = (result.data ?? []).map((team) => {
      const oneName = (value: unknown) => Array.isArray(value) ? String((value[0] as { full_name?: string } | undefined)?.full_name ?? "") : String((value as { full_name?: string } | null)?.full_name ?? "");
      return {
        id: String(team.id),
        team_name: String(team.team_name),
        category: team.category ? String(team.category) : null,
        group_name: team.group_name ? String(team.group_name) : null,
        player_names: [oneName(team.player_a), oneName(team.player_b)].filter(Boolean).join(" / "),
      } as Row;
    });
    errorText = result.error?.message ?? null;
  } else if (sectionKey === "matches") {
      const [matchesRes, courtsRes, membershipRes, brandingRes, scheduleTeamsRes, scoringRulesRes] = await Promise.all([
      supabase
        .from("matches")
        .select("id, round_name, match_number, status, court_id, assigned_referee_id, court_order, winner_team, scheduled_at, score_state, scoring_mode, sets_to_win, category, stage, group_name, bracket_round_index, bracket_category, placeholder_a, placeholder_b, referee_id_at_start, referee_name_at_start, team_a:teams!matches_team_a_fkey(id, team_name, category, player_a_id, player_b_id), team_b:teams!matches_team_b_fkey(id, team_name, category, player_a_id, player_b_id)")
        .eq("tournament_id", id)
        .order("court_id", { ascending: true, nullsFirst: false })
        .order("court_order", { ascending: true })
        .order("scheduled_at", { ascending: true, nullsFirst: false })
        .order("match_number", { ascending: true }),
      supabase
        .from("courts")
        .select("id, court_number, court_name, assigned_referee, is_active")
        .eq("tournament_id", id)
        .order("court_number", { ascending: true }),
      supabase.from("tournament_users").select("user_id").eq("tournament_id", id).eq("role", "referee"),
      supabase.from("event_branding").select("config").eq("tournament_id", id).maybeSingle(),
      supabase.from("teams").select("id, team_name, category, group_name, player_a_id, player_b_id, player_a:players!teams_player_a_id_fkey(full_name), player_b:players!teams_player_b_id_fkey(full_name)").eq("tournament_id", id).order("team_name", { ascending: true }),
      supabase.from("tournament_scoring_rules").select("category, stage, config").eq("tournament_id", id),
    ]);
    // Scoring rules are an optional migration for existing deployments. A missing
    // rules table must never make already-saved matches disappear from this page.
    errorText = matchesRes.error?.message ?? courtsRes.error?.message ?? scheduleTeamsRes.error?.message ?? null;
    const savedScoringRules = (scoringRulesRes.data ?? []) as SavedTournamentScoringRule[];
    const courtRows = (courtsRes.data ?? []) as { id: string; court_number: number; court_name: string | null; assigned_referee: string | null; is_active: boolean }[];
    const courtMap = new Map(courtRows.map((c) => [c.id, c.court_name ?? `Court ${c.court_number}`]));
    const matchRows = matchesRes.data ?? [];
    const nextCourtOrderById = Object.fromEntries(courtRows.map((court) => [
      String(court.id),
      Math.max(0, ...matchRows.filter((match) => String(match.court_id ?? "") === String(court.id)).map((match) => Number(match.court_order ?? 0))) + 1,
    ]));
    const scheduleTeams = (scheduleTeamsRes.data ?? []).map((team) => {
      const oneName = (value: unknown) => Array.isArray(value) ? String((value[0] as { full_name?: string } | undefined)?.full_name ?? "") : String((value as { full_name?: string } | null)?.full_name ?? "");
      return {
        id: String(team.id), team_name: String(team.team_name), category: team.category ? String(team.category) : null,
        group_name: team.group_name ? String(team.group_name) : null,
        player_names: [oneName(team.player_a), oneName(team.player_b)].filter(Boolean).join(" / "),
        player_a_id: team.player_a_id ? String(team.player_a_id) : null,
        player_b_id: team.player_b_id ? String(team.player_b_id) : null,
      };
    });
    const assignedRefereeByCourt = new Map(courtRows.map((court) => [court.id, court.assigned_referee]));
    const busyReferees = new Set(matchRows.filter((match) => match.status === "live" || match.status === "paused")
      .map((match) => match.assigned_referee_id ?? (match.court_id ? assignedRefereeByCourt.get(String(match.court_id)) : null))
      .filter((value): value is string => Boolean(value)));
    const refereeIds = [...new Set([
      ...courtRows.map((court) => court.assigned_referee),
      ...(membershipRes.data ?? []).map((membership) => membership.user_id),
      ...matchRows.map((match) => match.assigned_referee_id),
    ].filter((value): value is string => Boolean(value)))];
    const schedulableRefereeIds = new Set([
      ...courtRows.map((court) => court.assigned_referee),
      ...(membershipRes.data ?? []).map((membership) => membership.user_id),
    ].filter((value): value is string => Boolean(value)));
    const refereeRows = refereeIds.length ? await supabase.from("profiles").select("id, full_name").in("id", refereeIds) : { data: [], error: null };
    errorText = errorText ?? refereeRows.error?.message ?? null;
    const refereeMap = new Map((refereeRows.data ?? []).map((referee) => [String(referee.id), String(referee.full_name ?? "Wasit")]));
    const oneTeam = <T,>(team: T[] | T | null): T | null => (Array.isArray(team) ? team[0] : team) ?? null;
    const displayIds = readLiveDisplayMatchIds(brandingRes.data?.config);

    const scoringMatches: ScoringMatchItem[] = matchRows.map((m) => {
      const teamA = oneTeam(m.team_a);
      const teamB = oneTeam(m.team_b);
      const courtId = m.court_id ? String(m.court_id) : null;
      return {
        id: String(m.id),
        tournament_id: id,
        round_name: m.round_name ? String(m.round_name) : null,
        match_number: m.match_number ? Number(m.match_number) : null,
        stage: m.stage ? String(m.stage) : null,
        bracket_round_index: m.bracket_round_index === null || m.bracket_round_index === undefined ? null : Number(m.bracket_round_index),
        status: String(m.status ?? "scheduled"),
        court_id: courtId,
        court_label: (courtId && courtMap.get(courtId)) || "Court belum ditentukan",
        referee_label: (m.referee_name_at_start && m.status !== "scheduled" ? m.referee_name_at_start : null)
          ?? (m.assigned_referee_id ? refereeMap.get(String(m.assigned_referee_id)) : null)
          ?? (courtId ? refereeMap.get(courtRows.find((court) => court.id === courtId)?.assigned_referee ?? "") ?? null : null),
        assigned_referee_id: m.assigned_referee_id ? String(m.assigned_referee_id)
          : courtId ? courtRows.find((court) => court.id === courtId)?.assigned_referee ?? null : null,
        court_order: Number(m.court_order ?? m.match_number ?? 1),
        display_selected: displayIds.includes(String(m.id)),
        unavailable_referee_ids: [...busyReferees],
        participants_ready: Boolean(teamA?.id && teamB?.id),
        category: m.bracket_category ?? teamA?.category ?? teamB?.category ?? null,
        group_name: m.group_name ? String(m.group_name) : null,
        schedule_note: null,
        participant_format: teamA?.player_a_id && !teamA?.player_b_id ? "solo" : "team",
        scheduled_at: m.scheduled_at ? String(m.scheduled_at) : null,
        team_a_name: teamA?.team_name ?? m.placeholder_a ?? "Menunggu pemenang",
        team_b_name: teamB?.team_name ?? m.placeholder_b ?? "Menunggu pemenang",
        winner_team: m.winner_team ? String(m.winner_team) : null,
        score: normalizeMatchScoreState(m.score_state, m.bracket_category ?? m.category ?? teamA?.category ?? teamB?.category, m.round_name),
      };
    });

    return (
      <>
        <div className="workspace-section-heading">
          <div><span className="section-overline">TOURNAMENT DATA</span><h2>{title}</h2><p>{description}</p></div>
        </div>
          <section className="manual-match-panel">
            <div className="manual-match-heading"><div><span className="section-overline">CUSTOM MATCH</span><h3>Buat match manual</h3><p>Pilih lawan dari daftar pemain, lalu tentukan babak, court, wasit, dan urutannya.</p></div></div>
            <ScheduleMatchForm
              tournamentId={id}
              nextMatchNumber={Math.max(0, ...matchRows.map((match) => Number(match.match_number ?? 0))) + 1}
              nextCourtOrderById={nextCourtOrderById}
              courts={courtRows.filter((court) => court.is_active)}
              referees={(refereeRows.data ?? []).filter((referee) => schedulableRefereeIds.has(String(referee.id))).map((referee) => ({ id: String(referee.id), full_name: String(referee.full_name ?? "Wasit") }))}
              teams={scheduleTeams}
              isDemo={false}
            />
          </section>
          <TournamentScoringRulesForm
            tournamentId={id}
            categories={TOURNAMENT_CATEGORIES.map(({ id: categoryId, label }) => ({ id: categoryId, label }))}
            savedRules={savedScoringRules}
          />
        <OopScheduleGeneratorForm tournamentId={id} />
        {errorText ? (
          <div className="notice" role="alert"><span>!</span><p>Data match tidak dapat dimuat ({errorText}).</p></div>
        ) : (
          <MatchScoringConsole
            matches={scoringMatches}
            courts={courtRows.map((c) => ({
              id: c.id,
              tournament_id: id,
              label: c.court_name ?? `Court ${c.court_number}`,
            }))}
            referees={(refereeRows.data ?? []).map((referee) => ({ id: String(referee.id), tournament_id: id, label: String(referee.full_name ?? "Wasit") }))}
            isDemo={false}
            canAssignCourt
            canManageSchedule
            canDeleteMatch={["super_admin", "operator", "tournament_operator"].includes(profile.role)}
            readOnly
          />
        )}
      </>
    );
  } else if (sectionKey === "courts") {
    const [result, memberships, matches] = await Promise.all([
      supabase.from("courts").select("id, court_number, court_name, assigned_referee, is_active").eq("tournament_id", id).order("court_number", { ascending: true }),
      supabase.from("tournament_users").select("user_id").eq("tournament_id", id).eq("role", "referee"),
      supabase.from("matches").select("court_id, status").eq("tournament_id", id),
    ]);
    rows = (result.data ?? []) as Row[];
    errorText = result.error?.message ?? memberships.error?.message ?? matches.error?.message ?? null;
    const refereeIds = (memberships.data ?? []).map((item) => String(item.user_id));
    const profiles = refereeIds.length
      ? await supabase.from("profiles").select("id, full_name").in("id", refereeIds)
      : { data: [], error: null };
    errorText = errorText ?? profiles.error?.message ?? null;
    courtReferees = (profiles.data ?? []).map((referee) => ({ user_id: String(referee.id), label: referee.full_name || `Wasit ${String(referee.id).slice(0, 8)}` }));
    const matchesByCourt = new Map<string, string[]>();
    for (const match of matches.data ?? []) {
      const courtId = String(match.court_id);
      matchesByCourt.set(courtId, [...(matchesByCourt.get(courtId) ?? []), String(match.status)]);
    }
    const assignedCourtByReferee = new Map(rows.filter((court) => court.assigned_referee).map((court) => [String(court.assigned_referee), String(court.id)]));
    courtsWithBusyReferee = new Set(courtReferees.filter((referee) => {
      const otherCourt = assignedCourtByReferee.get(referee.user_id);
      if (!otherCourt) return false;
      const statuses = matchesByCourt.get(otherCourt) ?? [];
      return statuses.length === 0 || statuses.some((status) => !["completed", "cancelled"].includes(status));
    }).map((referee) => referee.user_id));
  } else if (sectionKey === "referees") {
    const [assignmentsResult, profilesResult] = await Promise.all([
      supabase
        .from("tournament_users")
        .select("user_id, role, created_at")
        .eq("tournament_id", id)
        .eq("role", "referee")
        .order("created_at", { ascending: true }),
      supabase.rpc("get_tournament_referee_directory", { p_tournament_id: id }),
    ]);
    rows = (assignmentsResult.data ?? []) as Row[];
    errorText = assignmentsResult.error?.message ?? profilesResult.error?.message ?? null;
    const assignedUserIds = rows.map((row) => String(row.user_id));
    const assignedProfiles = assignedUserIds.length
      ? await supabase.from("profiles").select("id, full_name").in("id", assignedUserIds)
      : { data: [], error: null };
    errorText = errorText ?? assignedProfiles.error?.message ?? null;
    const namesById = new Map((assignedProfiles.data ?? []).map((profile) => [String(profile.id), String(profile.full_name ?? "Wasit")]));
    rows = rows.map((row) => ({ ...row, full_name: namesById.get(String(row.user_id)) ?? "Wasit" }));
    const assignedIds = new Set(rows.map((row) => String(row.user_id)));
    const availableReferees = (profilesResult.data ?? []) as { id: string; full_name: string }[];
    refereeOptions = availableReferees
      .filter((referee) => !assignedIds.has(String(referee.id)))
      .map((referee) => ({ id: String(referee.id), full_name: String(referee.full_name) }));
  } else {
    // Supabase bracket and standings
    const [teamsRes, matchesRes, courtsRes, refereeMembershipRes] = await Promise.all([
      supabase.from("teams").select("id, team_name, category, group_name, player_a_id, player_b_id").eq("tournament_id", id),
      supabase.from("matches").select("id, round_name, match_number, status, winner_team, court_id, court_order, assigned_referee_id, referee_id_at_start, referee_name_at_start, scheduled_at, team_a, team_b, score_state, category, stage, group_name, bracket_round_index, bracket_slot_index, bracket_category, next_match_id, next_match_side, placeholder_a, placeholder_b, team_a_row:teams!matches_team_a_fkey(team_name, category), team_b_row:teams!matches_team_b_fkey(team_name, category)").eq("tournament_id", id).order("match_number", { ascending: true }),
      supabase.from("courts").select("id, court_number, court_name, assigned_referee, is_active").eq("tournament_id", id).order("court_number", { ascending: true }),
      supabase.from("tournament_users").select("user_id").eq("tournament_id", id).eq("role", "referee"),
    ]);
    const teamsData = (teamsRes.data ?? []) as { id: string; team_name: string; category: string | null; group_name: string | null }[];
    const activeAssignedCourts = (courtsRes.data ?? []).filter((court) => court.is_active && court.assigned_referee);
    const courtRefereeIds = [...new Set([
      ...activeAssignedCourts.map((court) => String(court.assigned_referee)),
      ...(refereeMembershipRes.data ?? []).map((membership) => String(membership.user_id)),
      ...(matchesRes.data ?? []).map((match) => match.assigned_referee_id ? String(match.assigned_referee_id) : null).filter((value): value is string => Boolean(value)),
    ])];
    const courtRefereeRows = courtRefereeIds.length
      ? await supabase.from("profiles").select("id, full_name, is_active, role, approval_status").in("id", courtRefereeIds)
      : { data: [], error: null };
    const validCourtReferees = new Map((courtRefereeRows.data ?? []).filter((referee) => referee.is_active && referee.role === "referee" && referee.approval_status === "approved").map((referee) => [String(referee.id), String(referee.full_name ?? "Wasit")]));
    const bracketCourts = activeAssignedCourts.filter((court) => validCourtReferees.has(String(court.assigned_referee))).map((court) => ({
      id: String(court.id), court_number: Number(court.court_number), court_name: String(court.court_name ?? `Court ${court.court_number}`),
      referee_name: validCourtReferees.get(String(court.assigned_referee))!,
    }));
    const scheduleCourts = (courtsRes.data ?? []).filter((court) => court.is_active).map((court) => ({ id: String(court.id), name: String(court.court_name ?? `Court ${court.court_number}`) }));
    const scheduleReferees = [...validCourtReferees.entries()].map(([refereeId, name]) => ({ id: refereeId, name }));
    const matchesData = (matchesRes.data ?? []) as {
      id: string;
      round_name: string | null;
      match_number: number | null;
      status: string;
      winner_team: string | null;
      team_a: string | null;
      team_b: string | null;
      court_id: string | null;
      court_order: number | null;
      assigned_referee_id: string | null;
      referee_id_at_start: string | null;
      referee_name_at_start: string | null;
      scheduled_at: string | null;
      score_state: MatchScoreState | null;
      bracket_round_index: number | null;
      bracket_slot_index: number | null;
      bracket_category: string | null;
      category: string | null;
      stage: string | null;
      group_name: string | null;
      next_match_id: string | null;
      next_match_side: "A" | "B" | null;
      placeholder_a: string | null;
      placeholder_b: string | null;
      team_a_row: { team_name: string; category: string | null }[] | { team_name: string; category: string | null } | null;
      team_b_row: { team_name: string; category: string | null }[] | { team_name: string; category: string | null } | null;
    }[];
    const oneTeam = (value: typeof matchesData[number]["team_a_row"]) => Array.isArray(value) ? value[0] ?? null : value;
    const bracketMatches = buildBracketNodeMatches(matchesData.map((match) => {
      const teamA = oneTeam(match.team_a_row);
      const teamB = oneTeam(match.team_b_row);
      return {
        id: match.id,
        round_name: match.round_name,
        match_number: match.match_number,
        category: match.bracket_category ?? match.category ?? teamA?.category ?? teamB?.category ?? null,
        status: match.status,
        court_id: match.court_id,
        court_order: match.court_order,
        assigned_referee_id: match.assigned_referee_id,
        referee_id_at_start: match.referee_id_at_start,
        referee_name_at_start: match.referee_name_at_start,
        scheduled_at: match.scheduled_at,
        referee_label: (match.referee_name_at_start && match.status !== "scheduled" ? match.referee_name_at_start : null)
          ?? (match.assigned_referee_id ? validCourtReferees.get(String(match.assigned_referee_id)) : null)
          ?? (match.court_id ? validCourtReferees.get(String(courtsRes.data?.find((court) => String(court.id) === match.court_id)?.assigned_referee ?? "")) ?? null : null),
        team_a_name: teamA?.team_name ?? match.placeholder_a ?? "BYE",
        team_b_name: teamB?.team_name ?? match.placeholder_b ?? "BYE",
        winner_team: match.winner_team,
        score: normalizeMatchScoreState(match.score_state, match.bracket_category ?? match.category ?? teamA?.category ?? teamB?.category, match.round_name),
        bracket_round_index: match.bracket_round_index,
        bracket_slot_index: match.bracket_slot_index,
        next_match_id: match.next_match_id,
        next_match_side: match.next_match_side,
        placeholder_a: match.placeholder_a,
        placeholder_b: match.placeholder_b,
      };
    }), new Map((courtsRes.data ?? []).map((court) => [String(court.id), String(court.court_name ?? `Court ${court.court_number}`)])));
    const groupCategories = [...new Set(teamsData.filter((team) => team.group_name).map((team) => team.category ?? "__uncategorized__"))];
    const groupStandings: GroupStageStandingGroup[] = groupCategories.flatMap((category) => {
      const categoryTeams = teamsData.filter((team) => (team.category ?? "__uncategorized__") === category && team.group_name);
      const groups = [...new Set(categoryTeams.map((team) => team.group_name!))].sort();
      return groups.map((groupName) => {
        const groupTeams = categoryTeams.filter((team) => team.group_name === groupName);
        const groupMatches = matchesData.filter((match) => match.stage === "group" && match.group_name === groupName && (match.category ?? match.bracket_category ?? "__uncategorized__") === category);
        const oneTeam = (value: typeof matchesData[number]["team_a_row"]) => Array.isArray(value) ? value[0] ?? null : value;
        const standings = calculateStandings(groupTeams, groupMatches.map((match) => {
          const teamA = oneTeam(match.team_a_row);
          const teamB = oneTeam(match.team_b_row);
          return {
            status: match.status,
            team_a_id: match.team_a ?? null,
            team_b_id: match.team_b ?? null,
            team_a_name: teamA?.team_name ?? null,
            team_b_name: teamB?.team_name ?? null,
            winner_team: match.winner_team,
            score: match.score_state ? normalizeMatchScoreState(match.score_state, match.category ?? match.bracket_category ?? teamA?.category ?? teamB?.category, "group") : null,
          };
        }));
        return {
          category,
          groupName,
          standings,
          matches: groupMatches.map((match) => {
            const teamA = oneTeam(match.team_a_row);
            const teamB = oneTeam(match.team_b_row);
            return {
              id: match.id,
              matchNumber: match.match_number,
              status: match.status,
              teamA: teamA?.team_name ?? "Tim A belum ditentukan",
              teamB: teamB?.team_name ?? "Tim B belum ditentukan",
              score: match.score_state ? normalizeMatchScoreState(match.score_state, match.category ?? match.bracket_category ?? teamA?.category ?? teamB?.category, "group") : null,
            };
          }),
        };
      });
    });
    const completedMatches = matchesData.filter((m) => m.status === "completed" && m.winner_team);
    return (
      <>
        <div className="workspace-section-heading">
          <div><span className="section-overline">STANDINGS & BRACKET</span><h2>{title}</h2><p>{description}</p></div>
        </div>
        <TournamentStandingsBracketPanel
          tournamentId={id}
          groups={groupStandings}
          bracketMatches={bracketMatches}
          history={completedMatches.map((match): MatchHistoryEntry => {
            const teamA = oneTeam(match.team_a_row);
            const teamB = oneTeam(match.team_b_row);
            const score = match.score_state ? normalizeMatchScoreState(match.score_state, match.category ?? match.bracket_category ?? teamA?.category ?? teamB?.category, match.round_name) : createInitialScoreState();
            const scoreText = score.sets.length ? score.sets.map((set) => `${set.a}-${set.b}`).join(", ") : `${score.currentSetGames.a}-${score.currentSetGames.b}`;
            return {
              id: match.id, number: match.match_number,
              category: formatMatchCategoryTitle(match.match_number, teamA?.category ?? teamB?.category) || "Tanpa kategori",
              round: match.round_name ?? "Match", teamA: teamA?.team_name ?? "Tim A", teamB: teamB?.team_name ?? "Tim B",
              winner: match.winner_team ?? "Belum ditentukan", score: scoreText,
              court: (match.court_id && scheduleCourts.find((court) => court.id === match.court_id)?.name) ?? "Court belum ditentukan",
            };
          })}
          canManage={profile.role !== "referee"}
          title={`${tournament.name} · Maindraw Bracket`}
          scheduleCourts={scheduleCourts}
          scheduleReferees={scheduleReferees}
          knockoutTools={<BracketGeneratorForm tournamentId={id} teams={teamsData} courts={bracketCourts} />}
        />
        {teamsData.length > 0 && (
          <div className="notice">
            <span>i</span>
            <p>
              {teamsData.length} peserta terdaftar pada turnamen ini.
            </p>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="workspace-section-heading">
        <div><span className="section-overline">TOURNAMENT DATA</span><h2>{title}</h2><p>{description}</p></div>
      </div>
      {sectionKey === "teams" && <><OopScheduleImportForm tournamentId={id} /><AddTeamForm tournamentId={id} /></>}
      {sectionKey === "courts" && (
        <AddCourtForm
          tournamentId={id}
          nextCourtNumber={rows.reduce((max, r) => Math.max(max, Number(r.court_number ?? 0)), 0) + 1}
        />
      )}
      {sectionKey === "referees" && isSuperAdmin && <CreateRefereeAccountForm />}
      {sectionKey === "referees" && <AddRefereeForm tournamentId={id} referees={refereeOptions} />}

      {errorText ? (
        <div className="notice" role="alert">
          <span>!</span>
          <p>Data tidak dapat dimuat karena izin query atau kebijakan RLS ({errorText}).</p>
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon="▦"
          title={`No ${title.toLowerCase()} yet`}
          description={`No ${title.toLowerCase()} records are available for this tournament.`}
        />
      ) : (
        <div className="workspace-record-list">
          {rows.map((row, index) => (
            <article className="workspace-record" key={String(row.id ?? row.user_id ?? index)}>
              <b>{recordTitle(sectionKey, row)}</b>
              <div className="record-actions">
                <span>{recordDetail(sectionKey, row)}</span>
                {sectionKey === "teams" && row.id && (
                  <form action={deleteTeamAction}>
                    <input type="hidden" name="tournament_id" value={id} />
                    <input type="hidden" name="team_id" value={String(row.id)} />
                    <button type="submit" className="mini-danger-btn">Hapus</button>
                  </form>
                )}
                {sectionKey === "courts" && row.id && (
                  <>
                    <AssignCourtRefereeForm
                      tournamentId={id}
                      courtId={String(row.id)}
                      courtLabel={String(row.court_name ?? `Court ${row.court_number ?? ""}`)}
                      assignedRefereeId={row.assigned_referee ? String(row.assigned_referee) : null}
                      referees={courtReferees.filter((referee) => referee.user_id === row.assigned_referee || !courtsWithBusyReferee.has(referee.user_id))}
                    />
                    <form action={toggleCourtActiveAction}>
                      <input type="hidden" name="tournament_id" value={id} />
                      <input type="hidden" name="court_id" value={String(row.id)} />
                      <input type="hidden" name="is_active" value={String(!Boolean(row.is_active))} />
                      <button type="submit" className={`mini-btn ${row.is_active ? "active" : ""}`}>
                        {row.is_active ? "Active ✓" : "Inactive"}
                      </button>
                    </form>
                    <form action={deleteCourtAction}>
                      <input type="hidden" name="tournament_id" value={id} />
                      <input type="hidden" name="court_id" value={String(row.id)} />
                      <button type="submit" className="mini-danger-btn">Hapus</button>
                    </form>
                  </>
                )}
                {sectionKey === "referees" && row.user_id && (
                  <form action={deleteTournamentRefereeAction}>
                    <input type="hidden" name="tournament_id" value={id} />
                    <input type="hidden" name="user_id" value={String(row.user_id)} />
                    <button type="submit" className="mini-danger-btn">Hapus</button>
                  </form>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

function recordTitle(section: SectionKey, row: Row) {
  if (section === "teams") return String(row.team_name ?? "Team");
  if (section === "courts") return String(row.court_name ?? `Court ${row.court_number ?? ""}`);
  if (section === "referees") return String(row.full_name ?? `Referee · ${String(row.user_id ?? "").slice(0, 8)}…`);
  return "";
}

function formatMatchCategoryTitle(matchNumber: number | null | undefined, category: string | null | undefined) {
  const labels: Record<string, string> = {
    men_open: "Men's Open",
    women_open: "Women's Open",
    mixed_open: "Mixed Open",
    men_35_plus: "Men's 35+",
    women_35_plus: "Women's 35+",
    mixed_35_plus: "Mixed 35+",
  };
  const categoryLabel = category ? labels[category] ?? category : "Tanpa kategori";
  return `Match ${matchNumber ?? "-"} (${categoryLabel})`;
}

function recordDetail(section: SectionKey, row: Row) {
  if (section === "teams") {
    const labels: Record<string, string> = {
      lower_bronze_mens: "Lower Bronze Men's",
      lower_bronze_womens: "Lower Bronze Women's",
      mixta_mens: "Mixta Men's",
      mixta_womens: "Mixta Women's",
    };
    const category = String(row.category ?? "");
    const categoryText = labels[category] ?? (category || "Category not set");
    const playersText = row.player_names ? ` · ${String(row.player_names)}` : "";
    return `${categoryText} · Grup ${String(row.group_name ?? "belum ditentukan")}${playersText}`;
  }
  if (section === "courts") return `${row.is_active ? "Active" : "Inactive"} · Referee ${row.assigned_referee ? "assigned" : "unassigned"}`;
  if (section === "referees") return "Assigned to this tournament";
  return "";
}

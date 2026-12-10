import { appRoles, type AppRole } from "@/lib/auth/roles";

export const DEMO_ROLE_COOKIE = "sepadel_demo_role";
export const DEMO_USER_COOKIE = "sepadel_demo_user";

const PLACEHOLDER_URL = "https://your-project-ref.supabase.co";
const PLACEHOLDER_KEY = "your-supabase-publishable-key";

export function hasSupabaseConfig(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) return false;
  if (url === PLACEHOLDER_URL || key === PLACEHOLDER_KEY) return false;
  return true;
}

export function isDemoModeEnabled(): boolean {
  return false;
}

export function isValidAppRole(value: string | undefined | null): value is (typeof appRoles)[number] {
  return Boolean(value && (appRoles as readonly string[]).includes(value));
}

export const DEMO_REFEREE_IDS = {
  ref1: "10000000-0000-4000-a000-000000000004",
  ref2: "10000000-0000-4000-a000-000000000014",
  ref3: "10000000-0000-4000-a000-000000000024",
  ref4: "10000000-0000-4000-a000-000000000034",
} as const;

export const DEMO_USER_IDS: Record<AppRole, string> = {
  super_admin: "10000000-0000-4000-a000-000000000001",
  operator: "10000000-0000-4000-a000-000000000002",
  tournament_operator: "10000000-0000-4000-a000-000000000003",
  referee: DEMO_REFEREE_IDS.ref1,
  organizer: "10000000-0000-4000-a000-000000000005",
};

export const DEMO_ROLE_LABELS: Record<AppRole, { title: string; description: string }> = {
  super_admin: {
    title: "Super Admin",
    description: "Akses tertinggi: buat/hapus turnamen & akun wasit, Branding Studio, dan seluruh hak role lain.",
  },
  operator: {
    title: "Operator",
    description: "Mengatur settingan turnamen, court, pemain/tim, jadwal, dan menugaskan wasit per court.",
  },
  tournament_operator: {
    title: "Tournament Operator",
    description: "Mengatur settingan & operasional turnamen spesifik yang ditugaskan kepadanya.",
  },
  organizer: {
    title: "Organizer (Videotron)",
    description: "Khusus menampilkan dan mengoperasikan Live Score di layar LED Videotron.",
  },
  referee: {
    title: "Referee (Wasit)",
    description: "Hanya mengadili pertandingan yang ditugaskan Operator: catat skor & durasi match.",
  },
};

"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession } from "@/lib/auth/authorization";
import { isTournamentId } from "@/lib/auth/tournaments";
import { addDemoAuditLog, getDemoStore } from "@/lib/demo/store";
import { createClient } from "@/lib/supabase/server";
import { readLiveDisplayMatchIds, withLiveDisplayMatchIds } from "@/lib/live-display/display-selection";

export type BrandingPersistResult = {
  ok: boolean;
  message: string;
  configJson?: string;
};

function layoutFingerprint(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const config = value as Record<string, unknown>;
  if (!Array.isArray(config.layoutElements)) return null;
  const elements = config.layoutElements as Array<Record<string, unknown>>;
  return JSON.stringify({
    width: config.width,
    height: config.height,
    layout: elements.map((element) => [element.id, element.x, element.y, element.width, element.height, element.zIndex, element.rotation, element.visible]),
  });
}

export async function saveBrandingConfigAction(
  tournamentId: string,
  configJson: string,
): Promise<BrandingPersistResult> {
  if (!isTournamentId(tournamentId)) {
    return { ok: false, message: "ID turnamen tidak valid." };
  }

  const { profile, isDemo } = await requireActiveSession();
  if (profile.role !== "super_admin") {
    return { ok: false, message: "Hanya Super Admin yang dapat menyimpan konfigurasi branding." };
  }

  if (isDemo) {
    const store = getDemoStore();
    let incoming: unknown;
    let current: unknown = {};
    try {
      incoming = JSON.parse(configJson);
      current = store.brandingConfigs[tournamentId] ? JSON.parse(store.brandingConfigs[tournamentId]) as unknown : {};
    } catch {
      return { ok: false, message: "Format JSON konfigurasi tidak valid." };
    }
    store.brandingConfigs[tournamentId] = JSON.stringify(withLiveDisplayMatchIds(incoming, readLiveDisplayMatchIds(current)));
    addDemoAuditLog(tournamentId, profile.role, "BRANDING_SAVED", "Konfigurasi Branding Studio disimpan (Demo).");
    revalidatePath("/branding-studio");
    revalidatePath("/live-display");
    return { ok: true, message: "Konfigurasi Branding Studio tersimpan di sesi Mode Demo." };
  }

  const supabase = await createClient();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(configJson);
  } catch {
    return { ok: false, message: "Format JSON konfigurasi tidak valid." };
  }

  const { data: existingBranding } = await supabase.from("event_branding").select("config").eq("tournament_id", tournamentId).maybeSingle();
  const mergedConfig = withLiveDisplayMatchIds(parsed, readLiveDisplayMatchIds(existingBranding?.config));

  const { data: savedBranding, error } = await supabase.from("event_branding").upsert(
    {
      tournament_id: tournamentId,
      config: mergedConfig,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "tournament_id" },
  ).select("config, updated_at").single();

  if (error) {
    console.error("Save event_branding failed:", error.code, error.message);
    return {
      ok: false,
      message: `Gagal menyimpan ke tabel event_branding (${error.code ?? "RLS/schema"}). Gunakan Export JSON sebagai cadangan.`,
    };
  }

  const submittedLayout = layoutFingerprint(parsed);
  const persistedLayout = layoutFingerprint(savedBranding?.config);
  if (!submittedLayout || !persistedLayout || submittedLayout !== persistedLayout) {
    console.error("Saved event_branding layout did not match submitted layout", tournamentId);
    return { ok: false, message: "Konfigurasi tersimpan tidak cocok dengan preview. Coba simpan lagi; layar belum dibuka." };
  }

  revalidatePath("/branding-studio");
  revalidatePath("/live-display");
  return { ok: true, message: "Konfigurasi Branding Studio tersimpan ke Supabase." };
}

export async function loadBrandingConfigAction(tournamentId: string): Promise<BrandingPersistResult> {
  if (!isTournamentId(tournamentId)) {
    return { ok: false, message: "ID turnamen tidak valid." };
  }

  const { isDemo } = await requireActiveSession();

  if (isDemo) {
    const store = getDemoStore();
    const saved = store.brandingConfigs[tournamentId];
    if (!saved) return { ok: false, message: "Belum ada konfigurasi tersimpan untuk turnamen ini di Mode Demo." };
    return { ok: true, message: "Konfigurasi dimuat dari Mode Demo.", configJson: saved };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("event_branding")
    .select("config")
    .eq("tournament_id", tournamentId)
    .maybeSingle();

  if (error) {
    console.error("Load event_branding failed:", error.code, error.message);
    return { ok: false, message: "Tidak dapat membaca tabel event_branding." };
  }
  if (!data?.config) {
    return { ok: false, message: "Belum ada konfigurasi tersimpan di Supabase untuk turnamen ini." };
  }

  return {
    ok: true,
    message: "Konfigurasi dimuat dari Supabase.",
    configJson: JSON.stringify(data.config),
  };
}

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

function canonicalConfigFingerprint(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const canonicalize = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(canonicalize);
    if (!item || typeof item !== "object") return item;
    return Object.fromEntries(Object.entries(item as Record<string, unknown>)
      .filter(([key]) => key !== "displayControl")
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, nested]) => [key, canonicalize(nested)]));
  };
  const config = value as Record<string, unknown>;
  if (!Array.isArray(config.layoutElements) || !Array.isArray(config.sponsors)) return null;
  return JSON.stringify(canonicalize(config));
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

  const { data: existingBranding, error: readError } = await supabase.from("event_branding").select("config").eq("tournament_id", tournamentId).maybeSingle();
  if (readError) {
    console.error("Read event_branding before save failed:", readError.code, readError.message);
    return { ok: false, message: `Konfigurasi server tidak dapat dibaca sebelum menyimpan (${readError.code ?? "RLS/schema"}).` };
  }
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

  const submittedConfig = canonicalConfigFingerprint(parsed);
  const persistedConfig = canonicalConfigFingerprint(savedBranding?.config);
  if (!submittedConfig || !persistedConfig || submittedConfig !== persistedConfig) {
    console.error("Saved event_branding config did not match submitted config", tournamentId);
    return { ok: false, message: "Layout tersimpan berbeda dari preview (termasuk asset/layer). Coba simpan lagi; layar belum dibuka." };
  }

  revalidatePath("/branding-studio");
  revalidatePath("/live-display");
  return { ok: true, message: `Konfigurasi dan ${Array.isArray((savedBranding?.config as Record<string, unknown> | null)?.layoutElements) ? ((savedBranding?.config as Record<string, unknown>).layoutElements as unknown[]).length : 0} layer sudah diverifikasi tersimpan di Supabase.` };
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

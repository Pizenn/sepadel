import { createClient } from "@/lib/supabase/server";
import { requirePageSession } from "@/lib/auth/authorization";
import { getDemoStore } from "@/lib/demo/store";
import { PageHeading } from "@/components/app-shell";
import { BrandingStudioEditor, type BrandingTournament } from "@/components/branding-studio-editor";

export const instant = false;

export default async function BrandingStudioPage() {
  const { isDemo } = await requirePageSession("branding-studio");

  let tournaments: BrandingTournament[] = [];
  let loadError: string | null = null;

  if (isDemo) {
    tournaments = getDemoStore().tournaments.map((t) => ({
      id: t.id,
      name: t.name,
      status: t.status,
      created_at: t.created_at,
    }));
  } else {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("tournaments")
      .select("id, name, status, created_at")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Branding Studio tournament list failed:", error.code, error.message);
      loadError = "Daftar turnamen tidak dapat dimuat.";
    }
    tournaments = (data ?? []) as BrandingTournament[];
  }

  return (
    <>
      <PageHeading
        eyebrow="DISPLAY CUSTOMIZATION"
        title="Branding Studio"
        description="Configure event identity and build a live preview for the four-court display."
      />
      <BrandingStudioEditor
        tournaments={tournaments}
        loadError={loadError}
      />
    </>
  );
}

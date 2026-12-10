"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function DashboardLiveSync({ tournamentId }: { tournamentId: string | null }) {
  const router = useRouter();
  useEffect(() => {
    if (!tournamentId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`tournament:${tournamentId}`)
      .on("broadcast", { event: "changed" }, () => router.refresh())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [router, tournamentId]);
  return null;
}

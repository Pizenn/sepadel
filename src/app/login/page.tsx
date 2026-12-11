import { redirect } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import { LoginForm } from "@/components/login-form";
import { getActiveProfile } from "@/lib/auth/authorization";
import { hasSupabaseConfig, isDemoModeEnabled } from "@/lib/demo/config";
import { getDemoStore } from "@/lib/demo/store";

export const instant = false;

export default async function LoginPage() {
  await connection();
  const profile = await getActiveProfile();
  if (profile.status === "active") {
    redirect(profile.profile.role === "referee" ? "/scoring" : "/dashboard");
  }

  const demoEnabled = isDemoModeEnabled();
  const supabaseConfigured = hasSupabaseConfig();

  const demoReferees = demoEnabled
    ? getDemoStore().refereeAccounts
        .filter((r) => r.is_active)
        .map((r) => {
          const assignedCourt = getDemoStore().courts.find((c) => c.assigned_referee === r.id);
          return {
            id: r.id,
            full_name: r.full_name,
            email: r.email,
            password: r.password,
            courtLabel: assignedCourt?.court_name ?? (assignedCourt ? `Court ${assignedCourt.court_number}` : "Siap ditugaskan"),
          };
        })
    : [];

  return (
    <main className="auth-page">
      <section className="auth-card auth-card-wide">
        <Link className="brand auth-brand" href="/login">
          <span className="brand-mark"><i /><i /><i /><i /></span>
          <span>SEPADEL<small>TOURNAMENT OS</small></span>
        </Link>
        <div className="auth-eyebrow">SECURE WORKSPACE</div>
        <h1>Welcome back</h1>
        <p className="auth-intro">Sign in to continue to SEPADEL Tournament Control.</p>
        <LoginForm
          demoEnabled={demoEnabled}
          supabaseConfigured={supabaseConfigured}
          demoReferees={demoReferees}
        />
        <p className="auth-footnote">
          {supabaseConfigured
            ? "Access is available to active SEPADEL accounts only."
            : "Environment Supabase (.env.local) belum diset; Anda dapat mencoba seluruh alur aplikasi melalui Mode Demo."}
        </p>
      </section>
    </main>
  );
}

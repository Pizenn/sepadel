import Link from "next/link";

export const instant = false;
export default async function UnauthorizedPage({ searchParams }: { searchParams: Promise<{ logout?: string }> }) {
  const params = await searchParams;
  const logoutFailed = params.logout === "failed";
  return <main className="auth-page"><section className="auth-card unauthorized-card"><div className="auth-emblem">!</div><div className="auth-eyebrow">ACCESS CONTROL</div><h1>{logoutFailed ? "Sign out needs attention" : "Access unavailable"}</h1><p className="auth-intro">{logoutFailed ? "Supabase could not confirm sign-out. Please retry or close this browser session." : "Your account is not authorized for this area, or its active profile could not be verified."}</p><Link className="auth-submit auth-link" href={logoutFailed ? "/login" : "/dashboard"}>{logoutFailed ? "Retry sign in" : "Back to dashboard"}</Link></section></main>;
}


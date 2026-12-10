"use client";

import { useActionState, useState } from "react";
import { signInAction, signInDemoAction, type LoginState } from "@/app/actions/auth";
import { DEMO_ROLE_LABELS } from "@/lib/demo/config";
import type { AppRole } from "@/lib/auth/roles";

const initialState: LoginState = {};

const staffDemoRoles: AppRole[] = ["super_admin", "operator", "tournament_operator", "organizer"];

export type DemoRefereeLoginOption = {
  id: string;
  full_name: string;
  email: string;
  password: string;
  courtLabel: string;
};

export function LoginForm({
  demoEnabled = false,
  supabaseConfigured = true,
  demoReferees = [],
}: {
  demoEnabled?: boolean;
  supabaseConfigured?: boolean;
  demoReferees?: DemoRefereeLoginOption[];
}) {
  const [state, formAction, pending] = useActionState(signInAction, initialState);
  const [showPassword, setShowPassword] = useState(false);

  return (
    <>
      <form action={formAction} className="auth-form">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required disabled={pending} />
        <div className="password-label">
          <label htmlFor="password">Password</label>
        </div>
        <div className="password-field">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            disabled={pending}
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
            aria-pressed={showPassword}
          >
            {showPassword ? "Sembunyikan" : "Tampilkan"}
          </button>
        </div>
        {state.error && <p className="auth-error" role="alert">{state.error}</p>}
        <button className="auth-submit" type="submit" disabled={pending}>
          {pending ? "Memverifikasi…" : "Masuk"}
        </button>
      </form>

      {demoEnabled && (
        <div className="demo-login-box">
          <div className="demo-login-header">
            <span className="demo-badge">MODE DEMO</span>
            <small>{supabaseConfigured ? "Uji tanpa mengubah database utama" : "Siap uji langsung tanpa Supabase"}</small>
          </div>
          <p className="demo-login-desc">
            Pilih peran pengelola atau salah satu dari 4 akun simulasi wasit (atau ketik email & password wasit di form atas):
          </p>
          <div className="demo-role-actions">
            {staffDemoRoles.map((role) => (
              <form key={role} action={signInDemoAction}>
                <input type="hidden" name="role" value={role} />
                <button type="submit" className="demo-role-button">
                  <b>{DEMO_ROLE_LABELS[role].title}</b>
                  <small>{DEMO_ROLE_LABELS[role].description}</small>
                </button>
              </form>
            ))}
          </div>

          {demoReferees.length > 0 && (
            <div className="demo-referee-section">
              <span className="demo-referee-title">AKUN SIMULASI WASIT ({demoReferees.length})</span>
              <div className="demo-referee-grid">
                {demoReferees.map((ref) => (
                  <form key={ref.id} action={signInDemoAction}>
                    <input type="hidden" name="role" value="referee" />
                    <input type="hidden" name="user_id" value={ref.id} />
                    <button type="submit" className="demo-role-button demo-ref-btn">
                      <b>♙ {ref.full_name}</b>
                      <small>{ref.courtLabel}</small>
                      <code className="demo-cred">{ref.email} · {ref.password}</code>
                    </button>
                  </form>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

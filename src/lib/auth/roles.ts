export const appRoles = ["super_admin", "referee"] as const;
export type AppRole = "super_admin" | "operator" | "tournament_operator" | "referee" | "organizer";
export type ProtectedPage = "dashboard" | "tournaments" | "courts" | "referees" | "scoring" | "branding-studio";

export const pageAccess: Record<ProtectedPage, readonly AppRole[]> = {
  dashboard: appRoles,
  tournaments: ["super_admin"],
  courts: ["super_admin"],
  referees: ["super_admin"],
  scoring: appRoles,
  "branding-studio": ["super_admin"],
};

export function canAccessPage(role: AppRole, page: ProtectedPage) {
  return pageAccess[page].includes(role);
}

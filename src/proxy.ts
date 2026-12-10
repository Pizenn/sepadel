import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { DEMO_ROLE_COOKIE, hasSupabaseConfig, isDemoModeEnabled, isValidAppRole } from "@/lib/demo/config";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const isProtectedPath = /^\/(dashboard|tournaments|courts|referees|scoring|branding-studio)(\/|$)/.test(
    request.nextUrl.pathname,
  );

  // Allow Demo Mode sessions when explicitly enabled or in non-production without Supabase config.
  if (isDemoModeEnabled()) {
    const demoRole = request.cookies.get(DEMO_ROLE_COOKIE)?.value;
    if (isValidAppRole(demoRole)) {
      return response;
    }
  }

  if (!hasSupabaseConfig()) {
    if (isProtectedPath) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    return response;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

  const supabase = createServerClient(supabaseUrl, supabasePublishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        response = NextResponse.next({ request });

        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });

        Object.entries(headers).forEach(([name, value]) => {
          response.headers.set(name, value);
        });
      },
    },
  });

  // Validate the cookie token for an early anonymous redirect. Protected layouts/pages
  // still verify the user and active profile server-side before authorizing access.
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();

  if (isProtectedPath && (claimsError || !claimsData?.claims)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};

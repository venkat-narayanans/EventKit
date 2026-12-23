import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  // Supabase sends people to the home page, not our callback, when it does not
  // recognise the return address. Finish the sign-in instead of dropping it.
  if (request.nextUrl.pathname === "/" && request.nextUrl.searchParams.has("code")) {
    const callback = request.nextUrl.clone();
    callback.pathname = "/auth/callback";
    return NextResponse.redirect(callback);
  }

  const response = NextResponse.next();
  const isProd = process.env.NODE_ENV === "production";

  // The payment window: its script, its frame, and the bank page it opens.
  const razorpay = "https://*.razorpay.com";

  // Allow 'unsafe-eval' in dev only for Next.js React Fast Refresh
  const scriptSrc = isProd
    ? `script-src 'self' 'unsafe-inline' https://www.googletagmanager.com ${razorpay}`
    : `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com ${razorpay}`;

  const csp = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://images.unsplash.com https://avatars.githubusercontent.com https://lh3.googleusercontent.com https://www.google-analytics.com ${razorpay}`,
    "font-src 'self' data:",
    `connect-src 'self' https://api.github.com https://*.supabase.co https://www.google-analytics.com ${razorpay}`,
    `frame-src 'self' ${razorpay}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self' ${razorpay}`,
    "frame-ancestors 'none'",
  ].join("; ");

  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=()"
  );
  response.headers.set("X-DNS-Prefetch-Control", "off");
  // Banks open in their own window and report back to the page that opened them.
  // Every student page is served from "/", so the exception covers only that.
  response.headers.set(
    "Cross-Origin-Opener-Policy",
    request.nextUrl.pathname === "/" ? "same-origin-allow-popups" : "same-origin"
  );

  if (isProd) {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload"
    );
  }

  if (request.nextUrl.pathname.startsWith("/api/")) {
    response.headers.set("Cache-Control", "no-store, max-age=0");
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};

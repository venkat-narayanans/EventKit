const isProd = process.env.NODE_ENV === "production";

// The payment window: its script, its frame, and the bank page it opens.
const razorpay = "https://*.razorpay.com";

const csp = [
  "default-src 'self'",
  // 'unsafe-eval' is only for React Fast Refresh in development.
  `script-src 'self' 'unsafe-inline' ${isProd ? "" : "'unsafe-eval' "}https://www.googletagmanager.com ${razorpay}`,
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

const securityHeaders = {
  "Content-Security-Policy": csp,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
  "X-DNS-Prefetch-Control": "off",
  "Cross-Origin-Opener-Policy": "same-origin",
  ...(isProd ? { "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload" } : {}),
};

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // On our own server: a small folder that runs without node_modules. nginx compresses there.
  ...(process.env.FEZTRA_SERVER_BUILD === "1" ? { output: "standalone", compress: false } : {}),
  // Next streams the title and description into the page body, except for crawlers it knows.
  // The AI crawlers are not on its list, so every visitor gets them in the head.
  htmlLimitedBots: /.*/,
  // Postgres for local work and tests. The live site uses Supabase.
  outputFileTracingExcludes: { "*": ["node_modules/@electric-sql/**"] },
  // The app does not use next/image. This also switches off its public resize address.
  images: { unoptimized: true },
  // Set here and not in a middleware, which would run, and count, on every single request.
  async headers() {
    return [
      { source: "/:path*", headers: Object.entries(securityHeaders).map(([key, value]) => ({ key, value })) },
      // Banks open in their own window and report back to the page that opened them.
      // Every student page is served from "/", so the exception covers only that.
      { source: "/", headers: [{ key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" }] },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/portal",
        destination: "/?view=portal",
      },
      {
        source: "/dashboard",
        destination: "/?view=dashboard",
      },
      {
        source: "/workspace",
        destination: "/?view=dashboard",
      },
      {
        source: "/organizer",
        destination: "/?view=dashboard",
      },
    ];
  },
  async redirects() {
    return [
      {
        // Supabase sends people to the home page, not our callback, when it does not
        // recognise the return address. Finish the sign-in instead of dropping it.
        source: "/",
        has: [{ type: "query", key: "code" }],
        destination: "/auth/callback",
        permanent: false,
      },
      {
        source: "/home",
        destination: "/",
        statusCode: 301,
      },
      {
        source: "/index",
        destination: "/",
        statusCode: 301,
      },
      {
        source: "/privacy-policy",
        destination: "/privacy",
        statusCode: 301,
      },
      {
        source: "/terms-of-service",
        destination: "/terms",
        statusCode: 301,
      },
      {
        source: "/contact-us",
        destination: "/contact",
        statusCode: 301,
      },
      {
        source: "/support",
        destination: "/contact",
        statusCode: 301,
      },
      {
        source: "/pricing",
        destination: "/#features",
        statusCode: 301,
      },
    ];
  },
};

export default nextConfig;

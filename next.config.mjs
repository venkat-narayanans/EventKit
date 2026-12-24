/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Postgres for local work and tests. The live site uses Supabase.
  outputFileTracingExcludes: { "*": ["node_modules/@electric-sql/**"] },
  // The app does not use next/image. This also switches off its public resize address.
  images: { unoptimized: true },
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

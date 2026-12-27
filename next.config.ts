import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  serverExternalPackages: ["pdf-parse", "pdfkit", "@napi-rs/canvas"],
  // pdf.js loads its worker from a runtime path, which file tracing can't see: ship it with every PDF route.
  outputFileTracingIncludes: {
    "/api/students/me/import/*": ["./node_modules/pdf-parse/dist/worker/**/*"],
    "/api/officer/jds": ["./node_modules/pdf-parse/dist/worker/**/*"],
    // Resume fonts are opened by path at runtime (the LaTeX routes measure the page with them too).
    "/api/students/me/resume*": ["./assets/resume-fonts/*.otf"],
    "/api/students/me/resume/*": ["./assets/resume-fonts/*.otf"],
    "/api/students/me/drives/*/apply": ["./assets/resume-fonts/*.otf"],
  },
  partialPrefetching: true,
  // Security headers on every response. No page-wide CSP (would need per-page script hashes; the frontend owns that);
  // /api JSON gets a deny-all CSP except the Overleaf hand-off page, which auto-submits a form with an inline script.
  async headers() {
    const base = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];
    return [
      { source: "/:path*", headers: base },
      { source: "/api/:path((?!students/me/resume/overleaf).*)", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }] },
    ];
  },
};

export default nextConfig;

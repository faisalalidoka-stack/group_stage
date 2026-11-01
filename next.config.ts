import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "microphone=(), geolocation=()" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },

  // The share-card route reads its fonts from assets/fonts at runtime. Their
  // path is built dynamically, so tell Next to ship them with the route.
  outputFileTracingIncludes: {
    "/api/card/*": ["./assets/fonts/**/*"],
    "/api/card/**": ["./assets/fonts/**/*"],
    "/api/card/\\[kind\\]/\\[id\\]": ["./assets/fonts/**/*"],
  },
};

export default nextConfig;

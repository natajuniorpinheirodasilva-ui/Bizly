import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// The Go API, reached through this site's origin so the HttpOnly session cookie stays first-party.
// API_URL is read on the server; NEXT_PUBLIC_API_URL is the older name, still accepted.
const apiUrl = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8080";

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      // /admin shows the internal admin page only when src/proxy.ts confirmed an admin (it always sets this
      // header); a rewrite here stays inside the server, unlike a proxy.ts rewrite behind -H 127.0.0.1
      beforeFiles: [
        {
          source: "/admin",
          has: [{ type: "header", key: "x-bizly-admin-page", value: "1" }],
          destination: "/admin-area",
        },
      ],
      afterFiles: [{ source: "/api/:path*", destination: `${apiUrl}/api/:path*` }],
      fallback: [],
    };
  },
};

export default withNextIntl(nextConfig);

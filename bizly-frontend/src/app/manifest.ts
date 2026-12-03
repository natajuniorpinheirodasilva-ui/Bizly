import type { MetadataRoute } from "next";
import { getTranslations } from "next-intl/server";

// Lets the panel be installed as an app (Android/desktop "Install", iPhone "Add to Home Screen").
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const t = await getTranslations("meta");
  return {
    id: "/dashboard",
    name: "Bizly",
    short_name: "Bizly",
    description: t("description"),
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f6f5f3",
    theme_color: "#0e6e73",
    icons: [
      { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

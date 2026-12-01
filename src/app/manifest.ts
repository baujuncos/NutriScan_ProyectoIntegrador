import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "NutriScan",
    short_name: "NutriScan",
    description:
      "Tu plataforma nutricional inteligente para deportistas y particulares.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#005ba4",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}

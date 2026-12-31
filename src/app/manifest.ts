import type { MetadataRoute } from "next";

// Makes the site installable as an app. No service worker on purpose: every open loads the live site, so deploys show up at once.
export default function manifest(): MetadataRoute.Manifest {
  const icons = (["192x192", "512x512"] as const).flatMap((sizes) =>
    (["any", "maskable"] as const).map((purpose) => ({ src: `/app-icon-${sizes.split("x")[0]}.png`, sizes, type: "image/png", purpose })),
  );
  return {
    id: "/",
    name: "Placify",
    short_name: "Placify",
    description: "Campus placements: verified skills, drives and applications.",
    start_url: "/login", // someone already signed in goes straight on to their workspace
    scope: "/",
    display: "standalone",
    background_color: "#fbf9f4",
    theme_color: "#0b1f3f",
    icons,
  };
}

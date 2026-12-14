import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    // Retired camping/RV guides: permanent (308) redirects to the homepage.
    return [
      "/guides",
      "/guides/buy-sell-used-rv-parts",
      "/guides/essential-gear-checklist",
      "/guides/kids-on-the-road-gear",
      "/guides/sell-used-rv-gear-2026",
    ].map((source) => ({ source, destination: "/", permanent: true }));
  },
};

export default nextConfig;

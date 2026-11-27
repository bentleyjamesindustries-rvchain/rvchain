import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/admin", "/desk", "/profile"],
      },
    ],
    sitemap: "https://rv-chain.com/sitemap.xml",
    host: "https://rv-chain.com",
  };
}

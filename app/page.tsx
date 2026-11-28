import type { Metadata } from "next";
import Hub from "@/components/pages/HubPage";

const SITE_URL = "https://rv-chain.com";
const TITLE = "RV Chain | Powersports marketplace for ATVs, dirt bikes and snowmobiles";
const DESCRIPTION =
  "RV Chain is a powersports marketplace for ATVs, dirt bikes, off-road trucks, racecars and snowmobiles. Contact: rvchain1@gmail.com.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "RV Chain",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "RV Chain" }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/og.jpg"],
  },
};

const orgJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "RV Chain",
  url: SITE_URL,
  email: "rvchain1@gmail.com",
  description:
    "A powersports marketplace for ATVs, dirt bikes, off-road trucks, racecars and snowmobiles.",
};

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />
      <Hub />
    </>
  );
}

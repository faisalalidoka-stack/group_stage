import type { Metadata } from "next";

import ExploreClient from "./ExploreClient";

export const metadata: Metadata = {
  title: "Explore tournaments · Group Stage",
  description:
    "Follow football tournaments run on Group Stage: live scores, fixtures and standings.",
  openGraph: {
    title: "Explore tournaments · Group Stage",
    description: "Follow live scores, fixtures and standings.",
    siteName: "Group Stage",
  },
};

export default function ExplorePage() {
  return <ExploreClient />;
}

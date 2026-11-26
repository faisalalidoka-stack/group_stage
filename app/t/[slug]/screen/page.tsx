import type { Metadata } from "next";
import { Suspense } from "react";

import ScreenClient from "./ScreenClient";

type Props = { params: Promise<{ slug: string }> };

export const metadata: Metadata = {
  title: "Venue screen · Group Stage",
  // A TV view, not something to show in search results.
  robots: { index: false, follow: false },
};

export default async function VenueScreenPage({ params }: Props) {
  const { slug } = await params;

  return (
    <Suspense fallback={null}>
      <ScreenClient slug={slug} />
    </Suspense>
  );
}

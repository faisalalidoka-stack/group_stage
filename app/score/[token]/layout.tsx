import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Score | Group Stage",
  robots: { index: false, follow: false },
};

export default function ScoreLayout({ children }: { children: React.ReactNode }) {
  return children;
}

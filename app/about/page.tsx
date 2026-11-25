import type { Metadata } from "next";
import "./about.css";
import AboutClient from "./AboutClient";

export const metadata: Metadata = {
  title: "About | Group Stage",
  description:
    "Group Stage helps football organisers run a tournament online: teams, lineups, fixtures, live scores and shareable results.",
  openGraph: {
    title: "About Group Stage",
    description: "Create. Compete. Share. Run your football tournament online.",
  },
};

export default function AboutPage() {
  return <AboutClient />;
}

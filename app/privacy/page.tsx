import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy notice | Group Stage",
};

const UPDATED = "25 October 2026";
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim();

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[#07090d] px-4 py-10 text-gray-300">
      <article className="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed">
        <Link href="/" className="text-emerald-400 hover:underline">
          &larr; Group Stage
        </Link>

        <h1 className="text-3xl font-black text-white">Privacy notice</h1>
        <p className="text-gray-500">Last updated {UPDATED}</p>

        <section>
          <h2 className="text-lg font-bold text-white">What this is</h2>
          <p className="mt-2">
            Group Stage helps organisers run football tournaments online. This
            notice explains what information the service holds and why.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">What we collect</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li>
              <strong className="text-white">Organisers:</strong> email
              address and password (stored securely by our sign-in provider),
              plus the tournaments, teams, results, photos and settings you
              enter.
            </li>
            <li>
              <strong className="text-white">Players:</strong> name, shirt
              number, preferred position and an optional photo, entered by an
              organiser or submitted by a team captain through a registration
              link.
            </li>
            <li>
              <strong className="text-white">Team captains:</strong> the name
              you give as the person submitting. You do not need an account.
            </li>
            <li>
              <strong className="text-white">Technical:</strong> to stop
              spam, a one-way scrambled form of your network address is kept
              with each registration submission for up to 30 days. It cannot
              be turned back into the address.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">What is public</h2>
          <p className="mt-2">
            Tournament pages are visible to anyone with the link. They show
            teams, fixtures, results, scorers, published lineups, gallery
            photos and, for approved players, their name, shirt number and
            photo. Pending registrations are never public.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">Children</h2>
          <p className="mt-2">
            Many players are under 18. Captains and organisers must have a
            parent or guardian&apos;s permission before submitting a minor&apos;s
            details or photo.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">Why we use it</h2>
          <p className="mt-2">
            Only to run tournaments: show results and lineups, let captains
            register squads, and keep the service secure. We do not sell your
            information or use it for advertising.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">Who handles it</h2>
          <p className="mt-2">
            Data is stored and served by our database, file-storage and
            hosting providers, who process it only to run the service.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">How long we keep it</h2>
          <p className="mt-2">
            Until an organiser deletes the tournament or asks us to remove
            something. Deleting a tournament removes its teams, players,
            results and lineups. Unused registration photos are cleaned up
            regularly.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">Your choices</h2>
          <p className="mt-2">
            You can ask to see, correct or remove information about you or a
            child in your care
            {CONTACT ? (
              <>
                {" "}
                by emailing{" "}
                <a
                  href={`mailto:${CONTACT}`}
                  className="text-emerald-400 hover:underline"
                >
                  {CONTACT}
                </a>
              </>
            ) : (
              <> by contacting the organiser of your tournament</>
            )}
            .
          </p>
        </section>
      </article>
    </main>
  );
}

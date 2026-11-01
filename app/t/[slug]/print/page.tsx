"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";

import PrintShell from "@/components/print/PrintShell";
import { formatDateRange, usePrintData } from "@/components/print/usePrintData";
import { knockoutStageName } from "@/lib/knockout";
import { getSiteUrl } from "@/lib/site";
import { qrSvgDataUrl } from "@/lib/qr";

export default function PrintableFixturesPage() {
  const { slug } = useParams<{ slug: string }>();
  const data = usePrintData(slug);
  const [qr, setQr] = useState("");
  const [url, setUrl] = useState("");

  useEffect(() => {
    let active = true;
    const link = `${getSiteUrl()}/t/${slug}`;

    void qrSvgDataUrl(link).then((image) => {
      if (!active) return;

      setUrl(link);
      setQr(image);
    });

    return () => {
      active = false;
    };
  }, [slug]);

  const rounds = useMemo(() => {
    if (data.status !== "ready") return [];

    const byRound = new Map<number, typeof data.matches>();

    for (const match of data.matches) {
      byRound.set(match.round_number, [...(byRound.get(match.round_number) ?? []), match]);
    }

    return Array.from(byRound.entries()).sort((a, b) => a[0] - b[0]);
  }, [data]);

  if (data.status === "loading") {
    return <p className="p-10 text-center text-gray-500">Loading...</p>;
  }

  if (data.status !== "ready") {
    return (
      <p className="p-10 text-center text-gray-600">
        {data.status === "error"
          ? data.message
          : "This tournament was not found, or it is a draft. If you are the organiser, sign in and open this page again."}
      </p>
    );
  }

  const { tournament, teams } = data;
  const name = (id: string) => teams.find((t) => t.id === id)?.name ?? "?";
  const dates = formatDateRange(tournament.starts_on, tournament.ends_on);

  return (
    <PrintShell slug={slug} pageSize="A4 portrait">
      <article className="mx-auto w-full max-w-[210mm] bg-white p-8 text-black shadow print:max-w-none print:p-0 print:shadow-none">
        <header className="flex items-start justify-between gap-6 border-b-4 border-black pb-4">
          <div className="min-w-0">
            <h1 className="text-3xl font-black leading-tight">{tournament.name}</h1>
            <p className="mt-1 text-sm text-gray-700">Fixtures &amp; results</p>
            {(dates || tournament.venue) && (
              <p className="mt-2 text-sm text-gray-600">
                {[dates, tournament.venue].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          {qr && (
            <div className="shrink-0 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR code" width={92} height={92} />
              <p className="mt-1 max-w-[92px] break-all text-[8px] leading-tight text-gray-500">{url}</p>
            </div>
          )}
        </header>

        {rounds.length === 0 && (
          <p className="mt-8 text-center text-gray-500">There are no fixtures yet.</p>
        )}

        {rounds.map(([round, matches]) => (
          <section key={round} className="mt-6 break-inside-avoid">
            <h2 className="mb-2 border-b border-gray-400 pb-1 text-sm font-black uppercase tracking-wide">
              {matches.every((m) => m.stage !== "GROUP")
                ? Array.from(new Set(matches.map((m) => knockoutStageName(m.stage)))).join(" & ")
                : `Round ${round}`}
            </h2>
            <table className="w-full border-collapse text-sm">
              <tbody>
                {matches.map((m) => {
                  const played = m.status === "FINISHED";

                  return (
                    <tr key={m.id} className="border-b border-gray-200">
                      <td className="w-[34mm] py-2 pr-2 text-xs text-gray-600">
                        {m.scheduled_at
                          ? new Date(m.scheduled_at).toLocaleString([], {
                              weekday: "short",
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : ""}
                      </td>
                      <td className="py-2 text-right font-semibold">{name(m.home_team_id)}</td>
                      <td className="w-[26mm] py-2 text-center font-black">
                        {played ? (
                          `${m.home_score} - ${m.away_score}`
                        ) : (
                          <span className="inline-block h-5 w-16 border border-gray-400 align-middle" />
                        )}
                      </td>
                      <td className="py-2 font-semibold">{name(m.away_team_id)}</td>
                      <td className="w-[30mm] py-2 pl-2 text-xs text-gray-500">{m.location ?? ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ))}

        <footer className="mt-8 border-t border-gray-300 pt-3 text-center text-xs text-gray-500">
          Live results and standings: {url}
        </footer>
      </article>
    </PrintShell>
  );
}

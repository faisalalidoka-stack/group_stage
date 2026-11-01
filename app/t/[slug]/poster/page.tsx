"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

import PrintShell from "@/components/print/PrintShell";
import { formatDateRange, usePrintData } from "@/components/print/usePrintData";
import { getSiteUrl } from "@/lib/site";
import { qrSvgDataUrl } from "@/lib/qr";

export default function PosterPage() {
  const { slug } = useParams<{ slug: string }>();
  const data = usePrintData(slug);
  const [qr, setQr] = useState("");
  const [url, setUrl] = useState("");

  useEffect(() => {
    let active = true;
    const link = `${getSiteUrl()}/t/${slug}`;

    void qrSvgDataUrl(link, 0).then((image) => {
      if (!active) return;

      setUrl(link);
      setQr(image);
    });

    return () => {
      active = false;
    };
  }, [slug]);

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
  const dates = formatDateRange(tournament.starts_on, tournament.ends_on);
  const teamSize = teams.length > 12 ? "text-base" : "text-xl";

  return (
    <PrintShell slug={slug} pageSize="A4 portrait">
      {/* One A4 page (210 x 297 mm minus the 12 mm print margin) */}
      <article className="mx-auto flex min-h-[273mm] w-[186mm] max-w-full flex-col items-center bg-white p-8 text-center text-black shadow print:min-h-0 print:h-[273mm] print:w-full print:p-0 print:shadow-none">
        <div className="mt-2 h-3 w-full bg-emerald-500" />

        {tournament.logo_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={tournament.logo_url}
            alt=""
            className="mt-8 h-28 w-28 object-contain"
          />
        )}

        <h1 className="mt-6 text-5xl font-black uppercase leading-[1.05] tracking-tight">
          {tournament.name}
        </h1>

        {(dates || tournament.venue) && (
          <div className="mt-5 text-xl font-semibold text-gray-700">
            {dates && <p>{dates}</p>}
            {tournament.venue && <p>{tournament.venue}</p>}
          </div>
        )}

        {teams.length > 0 && (
          <ul
            className={`mt-8 grid w-full max-w-[160mm] grid-cols-2 gap-x-6 gap-y-1 font-bold ${teamSize}`}
          >
            {teams.map((team) => (
              <li key={team.id} className="truncate">
                {team.name}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto flex flex-col items-center pb-6 pt-8">
          {qr && (
            <div className="rounded-2xl border-4 border-black p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR code" width={260} height={260} />
            </div>
          )}
          <p className="mt-5 text-2xl font-black">Scan for fixtures, live scores &amp; standings</p>
          <p className="mt-1 break-all text-sm text-gray-600">{url}</p>
        </div>

        <div className="h-3 w-full bg-emerald-500" />
      </article>
    </PrintShell>
  );
}

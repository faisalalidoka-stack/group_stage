"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, FileText, Printer, QrCode, Tv } from "lucide-react";

import { getSiteUrl } from "@/lib/site";
import { qrPngDataUrl, qrSvgDataUrl, qrSvgString } from "@/lib/qr";

type Props = {
  slug: string;
  /** False for a draft: the link and QR code will not work for other people yet. */
  published: boolean;
};

export default function QrAndPrint({ slug, published }: Props) {
  const [url, setUrl] = useState("");
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);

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

  function save(href: string, name: string) {
    const a = document.createElement("a");

    a.href = href;
    a.download = name;
    a.click();
  }

  async function downloadPng() {
    save(await qrPngDataUrl(url), `${slug}-qr.png`);
  }

  async function downloadSvg() {
    const blob = new Blob([await qrSvgString(url)], { type: "image/svg+xml" });
    const href = URL.createObjectURL(blob);

    save(href, `${slug}-qr.svg`);
    URL.revokeObjectURL(href);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this link:", url);
    }
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <div className="flex items-center gap-2">
        <QrCode size={18} className="text-emerald-400" />
        <h2 className="text-lg font-bold">QR code &amp; printables</h2>
      </div>
      <p className="mt-1 text-sm text-gray-500">
        Put the QR code on a poster or fixture sheet so people can follow results on their phone.
      </p>

      {!published && (
        <p className="mt-4 rounded-xl border border-yellow-400/20 bg-yellow-400/10 px-4 py-3 text-sm text-yellow-200">
          This tournament is still a draft, so the link and QR code will not open for other people
          until you publish it.
        </p>
      )}

      <div className="mt-5 flex flex-col gap-6 sm:flex-row sm:items-start">
        <div className="mx-auto shrink-0 rounded-xl bg-white p-2 sm:mx-0">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt={`QR code for ${url}`} width={180} height={180} />
          ) : (
            <div className="h-[180px] w-[180px]" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-4">
          <p className="break-all text-sm text-gray-300">{url}</p>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={copyLink}
              disabled={!url}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-400 hover:bg-emerald-400/20 disabled:opacity-50"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <button
              onClick={downloadPng}
              disabled={!url}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/5 disabled:opacity-50"
            >
              <Download size={14} /> QR (PNG)
            </button>
            <button
              onClick={downloadSvg}
              disabled={!url}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/5 disabled:opacity-50"
            >
              <Download size={14} /> QR (SVG, for print shops)
            </button>
          </div>

          <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
            <a
              href={`/t/${slug}/print`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/5"
            >
              <FileText size={14} /> Printable fixtures
            </a>
            <a
              href={`/t/${slug}/poster`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/5"
            >
              <Printer size={14} /> Poster
            </a>
            <a
              href={`/t/${slug}/screen`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 rounded-lg bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-400 hover:bg-emerald-400/20"
            >
              <Tv size={14} /> Venue screen (TV)
            </a>
          </div>
          <p className="text-xs text-gray-600">
            Both open a clean page. Use your browser&apos;s Print, then choose &quot;Save as PDF&quot;
            or your printer, and pick the paper size.
          </p>
          <p className="text-xs text-gray-600">
            The venue screen is a full-screen slideshow of live scores, standings and results for a
            TV or projector at the pitch. Open it on that device and press <b>F</b> for full screen.
            Add <code>?interval=20</code> to slow it down, or <code>?slides=live,standings</code> to
            pick slides.
          </p>
        </div>
      </div>
    </div>
  );
}

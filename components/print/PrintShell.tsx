"use client";

import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";

/** Screen-only toolbar plus the print rules shared by the printable pages. */
export default function PrintShell({
  slug,
  pageSize,
  children,
}: {
  slug: string;
  pageSize: "A4 portrait" | "A4 landscape";
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-gray-200 print:bg-white">
      <style>{`
        @page { size: ${pageSize}; margin: 12mm; }
        @media print {
          html, body { background: #fff !important; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      <div className="print:hidden sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-gray-300 bg-white px-4 py-3">
        <Link
          href={`/admin/${slug}`}
          className="flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-black"
        >
          <ArrowLeft size={16} /> Back
        </Link>
        <p className="hidden text-xs text-gray-500 sm:block">
          In the print window choose &quot;Save as PDF&quot; or a printer, and the paper size.
        </p>
        <button
          onClick={() => window.print()}
          className="flex items-center gap-2 rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800"
        >
          <Printer size={16} /> Print
        </button>
      </div>

      <div className="py-6 print:py-0">{children}</div>
    </div>
  );
}

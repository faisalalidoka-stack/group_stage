"use client";

import { useEffect } from "react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Shows up in the Vercel runtime/browser logs; swap for Sentry if you add it.
    console.error("Unhandled error", error.digest ?? "", error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#07090d] px-4 text-white">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-black">Something went wrong</h1>
        <p className="mt-2 text-sm text-gray-400">
          The page hit an unexpected problem. Try again, and if it keeps
          happening let the organiser know.
        </p>
        <button
          onClick={reset}
          className="mt-6 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-black hover:bg-emerald-400"
        >
          Try again
        </button>
      </div>
    </main>
  );
}

"use client";

import { useState } from "react";

export default function Home() {
  const [language, setLanguage] = useState<"EN" | "PT">("EN");

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <button
        className="absolute right-6 top-6 rounded-full border border-white/20 px-4 py-2 text-sm text-white/70 transition hover:border-white/50 hover:text-white"
        onClick={() => setLanguage((current) => (current === "EN" ? "PT" : "EN"))}
        type="button"
        aria-label={`Switch language. Current language: ${language}`}
      >
        {language}
      </button>
      <p className="mb-4 text-xs font-semibold uppercase tracking-[0.35em] text-violet-300">
        A game of perception
      </p>
      <h1 className="text-6xl font-bold tracking-tight sm:text-8xl">Outlier</h1>
      <p className="mt-5 text-lg text-white/60 sm:text-xl">
        Think Different. Beat the Crowd.
      </p>
      <div className="mt-10 flex w-full max-w-sm flex-col gap-3 sm:flex-row">
        <button
          className="flex-1 rounded-xl bg-violet-500 px-6 py-4 font-semibold text-white transition hover:bg-violet-400"
          type="button"
        >
          Play Daily
        </button>
        <button
          className="flex-1 rounded-xl border border-white/20 px-6 py-4 font-semibold text-white transition hover:border-white/50"
          type="button"
        >
          Create Room
        </button>
      </div>
    </main>
  );
}

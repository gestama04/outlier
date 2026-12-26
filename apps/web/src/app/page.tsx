"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export default function Home() {
  const [language, setLanguage] = useState<"en" | "pt">("en");

  useEffect(() => {
    const savedLanguage = window.localStorage.getItem("outlier_locale");
    if (savedLanguage === "en" || savedLanguage === "pt") {
      setLanguage(savedLanguage);
    }
  }, []);

  function toggleLanguage() {
    const nextLanguage = language === "en" ? "pt" : "en";
    window.localStorage.setItem("outlier_locale", nextLanguage);
    setLanguage(nextLanguage);
  }

  const copy =
    language === "pt"
      ? {
          tagline: "Um jogo de perceção",
          subtitle: "Pensa diferente. Supera a multidão.",
          play: "Jogar diariamente",
          create: "Criar sala",
          coming: "A seguir"
        }
      : {
          tagline: "A game of perception",
          subtitle: "Think Different. Beat the Crowd.",
          play: "Play Daily",
          create: "Create Room",
          coming: "Coming next"
        };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <button
        className="absolute right-6 top-6 rounded-full border border-white/20 px-4 py-2 text-sm text-white/70 transition hover:border-white/50 hover:text-white"
        onClick={toggleLanguage}
        type="button"
        aria-label={`Switch language. Current language: ${language.toUpperCase()}`}
      >
        {language.toUpperCase()}
      </button>
      <p className="mb-4 text-xs font-semibold uppercase tracking-[0.35em] text-violet-300">
        {copy.tagline}
      </p>
      <h1 className="text-6xl font-bold tracking-tight sm:text-8xl">Outlier</h1>
      <p className="mt-5 text-lg text-white/60 sm:text-xl">
        {copy.subtitle}
      </p>
      <div className="mt-10 flex w-full max-w-sm flex-col gap-3 sm:flex-row">
        <Link
          className="flex-1 rounded-xl bg-violet-500 px-6 py-4 font-semibold text-white transition hover:bg-violet-400"
          href={`/daily?locale=${language}`}
        >
          {copy.play}
        </Link>
        <button
          className="flex-1 cursor-not-allowed rounded-xl border border-white/10 px-6 py-4 font-semibold text-white/50"
          disabled
          type="button"
        >
          {copy.create}
          <span className="mt-1 block text-xs font-normal text-white/35">
            {copy.coming}
          </span>
        </button>
      </div>
    </main>
  );
}

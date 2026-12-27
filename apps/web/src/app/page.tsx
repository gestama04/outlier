"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Locale } from "@outlier/contracts";
import SiteHeader from "../components/SiteHeader";

export default function Home() {
  const [locale, setLocale] = useState<Locale>("en");
  useEffect(() => {
    const saved = window.localStorage.getItem("outlier_locale");
    const preferred = saved === "pt" ? "pt" : "en";
    setLocale(preferred);
    document.documentElement.lang = preferred;
  }, []);

  const pt = locale === "pt";
  const bars = pt
    ? [
        ["Queijo", "34%", "COMUM", "common"],
        ["Cogumelos", "12%", "INVULGAR", "uncommon"],
        ["Anchovas", "2%", "OUTLIER", "outlier"]
      ] as const
    : [
        ["Cheese", "34%", "COMMON", "common"],
        ["Mushrooms", "12%", "UNCOMMON", "uncommon"],
        ["Anchovies", "2%", "OUTLIER", "outlier"]
      ] as const;

  return (
    <main className="min-h-screen">
      <SiteHeader locale={locale} onLocaleChange={setLocale} />
      <div className="mx-auto max-w-4xl px-5 pb-16 pt-8 sm:px-8 sm:pt-14">
        <div className="border-y py-3 text-center text-[11px] font-bold tracking-[0.22em]" style={{ borderColor: "var(--border)", color: "var(--muted)" }}>
          {pt ? "EDIÇÃO DIÁRIA · PT / EN" : "DAILY EDITION · PT / EN"}
        </div>
        <section className="py-10 text-center sm:py-14">
          <h1 className="font-display text-5xl font-extrabold leading-[0.95] tracking-tight sm:text-7xl">
            {pt ? "Pensa diferente." : "Think different."}<br />
            <span style={{ color: "var(--accent)" }}>{pt ? "Supera a multidão." : "Beat the crowd."}</span>
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-base leading-7" style={{ color: "var(--ink-secondary)" }}>
            {pt
              ? "Dá uma resposta válida que menos de 10% dos jogadores escolheria."
              : "Give a valid answer that fewer than 10% of players would pick."}
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href={`/daily?locale=${locale}`} className="primary-button focus-ring rounded-xl px-6 py-4 text-sm font-bold">
              {pt ? "Jogar o diário de hoje" : "Play Today's Daily"} <span aria-hidden="true">→</span>
            </Link>
            <button type="button" disabled className="surface rounded-xl px-6 py-4 text-sm font-bold opacity-55">
              {pt ? "Salas ao vivo" : "Live Rooms"}
              <span className="ml-2 rounded-full px-2 py-1 text-[10px]" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>{pt ? "Em breve" : "Coming in v0.4"}</span>
            </button>
          </div>
        </section>

        <section className="surface mx-auto max-w-2xl rounded-2xl p-5 sm:p-7">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold tracking-tight">{pt ? "Como funciona a raridade" : "How rarity works"}</h2>
            <span className="font-mono text-xs" style={{ color: "var(--muted)" }}>{pt ? "UM INGREDIENTE DE PIZZA" : "A PIZZA TOPPING"}</span>
          </div>
          <div className="mt-5 space-y-4">
            {bars.map(([name, percent, label, tone], index) => (
              <div key={name}>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="font-bold">{name}</span>
                  <span className="font-mono">{percent}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full" style={{ background: "var(--border)" }}>
                  <div className="h-full rounded-full" style={{
                    width: `${[34, 12, 2][index]}%`,
                    background: tone === "outlier" ? "var(--outlier-fg)" : tone === "uncommon" ? "var(--uncommon-fg)" : "var(--common-fg)"
                  }} />
                </div>
                <p className="mt-1 text-[10px] font-bold tracking-widest" style={{ color: tone === "outlier" ? "var(--outlier-fg)" : "var(--muted)" }}>{label}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-10 grid grid-cols-1 divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0" style={{ borderColor: "var(--border)" }}>
          {[
            pt ? "1. Uma pergunta diária" : "1. One daily prompt",
            pt ? "2. Mira abaixo de 10%" : "2. Aim below 10%",
            pt ? "3. Partilha sem spoilers" : "3. Share without spoilers"
          ].map((item) => (
            <p key={item} className="py-4 text-center text-sm font-bold sm:px-4">{item}</p>
          ))}
        </section>
      </div>
    </main>
  );
}

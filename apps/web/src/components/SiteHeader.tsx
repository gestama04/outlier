"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Locale } from "@outlier/contracts";

export default function SiteHeader({
  locale,
  onLocaleChange
}: {
  locale?: Locale;
  onLocaleChange?: (locale: Locale) => void;
}) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [language, setLanguage] = useState<Locale>(locale ?? "en");
  const activeLocale = locale ?? language;

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("outlier_theme");
    const initial = savedTheme === "dark" ? "dark" : "light";
    setTheme(initial);
    document.documentElement.dataset.theme = initial;
  }, []);

  useEffect(() => {
    if (locale !== undefined) setLanguage(locale);
  }, [locale]);

  useEffect(() => {
    document.documentElement.lang = activeLocale;
  }, [activeLocale]);

  function setSiteTheme(next: "light" | "dark") {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("outlier_theme", next);
  }

  function switchLocale(next: Locale) {
    setLanguage(next);
    window.localStorage.setItem("outlier_locale", next);
    document.documentElement.lang = next;
    if (window.location.pathname === "/daily") {
      const url = new URL(window.location.href);
      url.searchParams.set("locale", next);
      window.history.replaceState(null, "", url);
      if (!onLocaleChange) window.location.reload();
    }
    onLocaleChange?.(next);
  }

  return (
    <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 py-5 sm:px-6">
      <Link href="/" className="flex items-center gap-3" aria-label="Outlier home">
        <svg width="25" height="25" viewBox="0 0 25 25" aria-hidden="true">
          {[0, 1, 2].flatMap((row) =>
            [0, 1, 2].map((col) => {
              const highlight = row === 0 && col === 2;
              return (
                <circle
                  key={`${row}-${col}`}
                  cx={4 + col * 8}
                  cy={4 + row * 8}
                  r={highlight ? 3 : 2}
                  fill={highlight ? "var(--accent)" : "var(--ink-secondary)"}
                  opacity={highlight ? 1 : 0.42}
                />
              );
            })
          )}
        </svg>
        <span className="font-display text-xl font-extrabold tracking-tight">OUTLIER</span>
      </Link>
      <div className="flex items-center gap-2">
        <div className="flex rounded-full border p-1" style={{ borderColor: "var(--border)" }}>
          {(["pt", "en"] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => switchLocale(item)}
              className="rounded-full px-2.5 py-1 text-xs font-bold"
              style={{
                background: activeLocale === item ? "var(--ink)" : "transparent",
                color: activeLocale === item ? "var(--canvas)" : "var(--ink-secondary)"
              }}
            >
              {item.toUpperCase()}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="focus-ring grid h-9 w-9 place-items-center rounded-full border"
          style={{ borderColor: "var(--border)", color: "var(--ink)" }}
          onClick={() => setSiteTheme(theme === "light" ? "dark" : "light")}
          aria-label={theme === "light" ? "Use Studio Dark" : "Use Paper Light"}
        >
          {theme === "light" ? "☾" : "☀"}
        </button>
      </div>
    </header>
  );
}

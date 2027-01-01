"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  DailyChallengeResponseSchema,
  DailySubmissionResultSchema
} from "@outlier/contracts";
import type {
  DailyChallengeResponse,
  DailySubmissionResult,
  Locale,
  RarityTier
} from "@outlier/contracts";
import SiteHeader from "../../components/SiteHeader";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const LOCALE_KEY = "outlier_locale";
const PLAYER_KEY = "outlier_player_token";

function readLocale(): Locale {
  const fromUrl = new URLSearchParams(window.location.search).get("locale");
  if (fromUrl !== null) return fromUrl === "pt" ? "pt" : "en";
  return window.localStorage.getItem(LOCALE_KEY) === "pt" ? "pt" : "en";
}

function countdownText(locale: Locale) {
  const now = new Date();
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  const seconds = Math.max(0, Math.floor((next.getTime() - now.getTime()) / 1000));
  const hh = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return `${locale === "pt" ? "Próximo desafio em" : "Next daily challenge in"} ${hh}:${mm}:${ss}`;
}

export default function DailyPage() {
  const [locale, setLocale] = useState<Locale>("en");
  const [localeReady, setLocaleReady] = useState(false);
  const [challenge, setChallenge] = useState<DailyChallengeResponse | null>(null);
  const [result, setResult] = useState<DailySubmissionResult | null>(null);
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [nowTick, setNowTick] = useState(0);
  const pt = locale === "pt";

  useEffect(() => {
    if (result === null) return;
    const timer = window.setInterval(() => setNowTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [result]);

  useEffect(() => {
    const preferred = readLocale();
    setLocale(preferred);
    document.documentElement.lang = preferred;
    window.localStorage.setItem(LOCALE_KEY, preferred);
    setLocaleReady(true);
  }, []);

  useEffect(() => {
    if (!localeReady) return;
    document.documentElement.lang = locale;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const token = window.localStorage.getItem(PLAYER_KEY);
    const headers = new Headers();
    if (token) headers.set("x-player-token", token);
    fetch(`${API_URL}/daily?locale=${locale}`, { headers, credentials: "include", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(pt ? "Não foi possível carregar o desafio." : "Could not load today's challenge.");
        const issued = response.headers.get("x-player-token");
        if (issued) window.localStorage.setItem(PLAYER_KEY, issued);
        const parsed = DailyChallengeResponseSchema.parse(await response.json());
        setChallenge(parsed);
        setResult(parsed.existingSubmission);
      })
      .catch((cause) => {
        if (!(cause instanceof DOMException && cause.name === "AbortError")) {
          setError(cause instanceof Error ? cause.message : "");
        }
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [locale, localeReady, pt]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!challenge || result || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const token = window.localStorage.getItem(PLAYER_KEY);
      const headers = new Headers({ "content-type": "application/json" });
      if (token) headers.set("x-player-token", token);
      const response = await fetch(`${API_URL}/daily/submit`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          dailyChallengeId: challenge.dailyChallengeId,
          answer,
          requestId: crypto.randomUUID()
        })
      });
      if (!response.ok) throw new Error(response.status === 429
        ? (pt ? "Muitas tentativas. Espera um minuto." : "Too many attempts. Please wait a minute.")
        : (pt ? "Não foi possível verificar a resposta." : "Could not check your answer."));
      const issued = response.headers.get("x-player-token");
      if (issued) window.localStorage.setItem(PLAYER_KEY, issued);
      const parsed = DailySubmissionResultSchema.parse(await response.json());
      setResult(parsed);
      setChallenge((current) => current ? { ...current, totalValidSubmissions: parsed.totalValidSubmissions, playerStats: parsed.playerStats } : current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "");
    } finally {
      setSubmitting(false);
    }
  }

  async function copyResult() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.shareText);
    } catch {
      setError(
        pt
          ? "Não foi possível copiar o resultado."
          : "Could not copy the result."
      );
      return;
    }
    setError("");
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  const tierCopy: Record<RarityTier, { label: string; verdict: string }> = pt
    ? {
        OUTLIER: { label: "OUTLIER", verdict: "Brilhante — superaste a margem dos 10%!" },
        UNCOMMON: { label: "INVULGAR", verdict: "Boa escolha, apenas fora do território Outlier." },
        COMMON: { label: "COMUM", verdict: "Escolha popular — a multidão pensou nisso também." },
        INVALID: { label: "INVÁLIDA", verdict: "Não reconhecida para este desafio." }
      }
    : {
        OUTLIER: { label: "OUTLIER", verdict: "Brilliant — you beat the 10% mark!" },
        UNCOMMON: { label: "UNCOMMON", verdict: "Solid pick, just outside Outlier territory." },
        COMMON: { label: "COMMON", verdict: "Popular pick — the crowd thought of this too." },
        INVALID: { label: "INVALID", verdict: "Not recognized for this challenge." }
      };

  const playerRow = result?.crowdComparison.find((row) => row.isPlayerAnswer);

  return (
    <main className="min-h-screen">
      <SiteHeader locale={locale} onLocaleChange={setLocale} />
      <div className="mx-auto w-full max-w-xl px-4 pb-16 sm:px-6">
        {challenge && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <span className="surface rounded-full px-3 py-1.5 text-xs font-semibold tabular-nums">#{challenge.challengeNumber} · {challenge.challengeDate}</span>
              {(challenge.playerStats.currentStreak > 0) && (
                <span className="surface rounded-full px-3 py-1.5 text-xs font-bold">🔥 {challenge.playerStats.currentStreak} {pt
                  ? challenge.playerStats.currentStreak === 1 ? "dia" : "dias"
                  : challenge.playerStats.currentStreak === 1 ? "day" : "days"}</span>
              )}
            </div>
            <span className="text-xs" style={{ color: "var(--muted)" }}>
              {challenge.totalValidSubmissions} {pt
                ? challenge.totalValidSubmissions === 1 ? "resposta válida" : "respostas válidas"
                : challenge.totalValidSubmissions === 1 ? "valid answer" : "valid answers"}
            </span>
          </div>
        )}

        {loading ? (
          <p className="mt-16 text-center" style={{ color: "var(--muted)" }} role="status">{pt ? "A carregar…" : "Loading…"}</p>
        ) : error && !challenge ? (
          <div className="surface mt-10 rounded-2xl p-5 text-center" role="alert">{error}</div>
        ) : challenge ? (
          <section className="surface mt-5 rounded-2xl p-5 sm:p-8">
            <p className="text-[11px] font-bold tracking-[0.18em]" style={{ color: "var(--accent)" }}>{pt ? "SUPERA A MULTIDÃO · < 10%" : "BEAT THE CROWD · < 10%"}</p>
            <h1 className="font-display mt-3 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">{challenge.prompt}</h1>

            {!result ? (
              <form className="mt-7" onSubmit={submit}>
                <div className="relative">
                  <input
                    autoComplete="off"
                    maxLength={100}
                    value={answer}
                    onChange={(event) => setAnswer(event.target.value)}
                    onFocus={(event) =>
                      event.currentTarget.form?.scrollIntoView({
                        block: "center",
                        behavior: "smooth"
                      })
                    }
                    placeholder={pt ? "A tua resposta" : "Your answer"}
                    className="focus-ring w-full rounded-xl border bg-transparent px-4 py-4 pr-16 outline-none"
                    style={{ borderColor: "var(--border)", color: "var(--ink)" }}
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs tabular-nums" style={{ color: "var(--muted)" }}>{answer.length}/100</span>
                </div>
                {error && <p className="mt-3 text-sm" style={{ color: "var(--invalid-fg)" }} role="alert">{error}</p>}
                <button type="submit" disabled={submitting || !answer.trim()} className="primary-button focus-ring mt-3 w-full rounded-xl px-5 py-4 text-sm font-bold disabled:cursor-wait disabled:opacity-50">
                  {submitting ? (pt ? "A verificar…" : "Checking…") : (pt ? "Confirmar resposta" : "Lock in answer")}
                </button>
              </form>
            ) : (
              <div className="animate-result-in mt-7" aria-live="polite">
                <div className={`rounded-xl p-5 ${result.evaluation.tier === "OUTLIER" ? "outlier-celebrate relative overflow-hidden" : ""}`} style={{ background: `var(--${result.evaluation.tier === "OUTLIER" ? "outlier" : result.evaluation.tier === "UNCOMMON" ? "uncommon" : result.evaluation.tier === "COMMON" ? "common" : "invalid"}-bg)` }}>
                  <span className="text-xs font-bold tracking-[0.16em]" style={{ color: `var(--${result.evaluation.tier === "OUTLIER" ? "outlier" : result.evaluation.tier === "UNCOMMON" ? "uncommon" : result.evaluation.tier === "COMMON" ? "common" : "invalid"}-fg)` }}>
                    <span>{tierCopy[result.evaluation.tier].label}</span>{result.evaluation.tier === "OUTLIER" && <span className="ml-1" aria-hidden="true">✦</span>}
                  </span>
                  <p className="font-display mt-2 text-xl font-bold tracking-tight">{tierCopy[result.evaluation.tier].verdict}</p>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-xl border p-4" style={{ borderColor: "var(--border)" }}>
                    <p className="text-[11px] font-bold uppercase" style={{ color: "var(--muted)" }}>{pt ? "Multidão" : "Crowd Share"}</p>
                    <p className="font-display mt-2 text-3xl font-bold tabular-nums">{(result.evaluation.estimatedProbability * 100).toFixed(1)}%</p>
                  </div>
                  <div className="rounded-xl border p-4" style={{ borderColor: "var(--border)" }}>
                    <p className="text-[11px] font-bold uppercase" style={{ color: "var(--muted)" }}>{pt ? "Pontuação" : "Score"}</p>
                    <p className="font-display mt-2 text-3xl font-bold tabular-nums">{result.evaluation.score}<span className="text-base font-medium" style={{ color: "var(--muted)", fontFamily: "var(--font-jakarta), sans-serif" }}> / 100</span></p>
                  </div>
                </div>
                <p className="mt-4 text-sm" style={{ color: "var(--ink-secondary)" }}>
                  {pt ? "Escreveste " : "You wrote "}<strong>“{result.evaluation.rawText}”</strong>
                  {result.evaluation.valid &&
                    result.evaluation.displayName &&
                    result.evaluation.displayName.trim().toLowerCase() !== result.evaluation.rawText.trim().toLowerCase() && (
                      <> → <strong>{result.evaluation.displayName}</strong></>
                    )}
                </p>
                <div className="mt-6">
                  <h2 className="text-sm font-bold">{pt ? "A multidão" : "The Crowd"}</h2>
                  <ul className="mt-3 space-y-3">
                    {result.crowdComparison.map((row, index) => (
                      <li key={row.canonicalAnswerId}>
                        <div className="mb-1 flex items-center justify-between text-sm">
                          <span className="truncate font-bold">{row.displayName}{row.isPlayerAnswer && <span className="ml-2 rounded-full px-2 py-0.5 text-[9px]" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>{pt ? "TU" : "YOU"}</span>}</span>
                          <span className="font-semibold tabular-nums">{(row.estimatedProbability * 100).toFixed(1)}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full" style={{ background: "var(--border)" }}>
                          <div className="animate-bar-fill h-full rounded-full" style={{ width: `${Math.max(3, row.estimatedProbability * 100)}%`, background: `var(--${row.tier.toLowerCase()}-fg)`, animationDelay: `${index * 60}ms` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                  {!playerRow && result.evaluation.valid && result.evaluation.displayName && (
                    <p className="mt-4 border-t pt-3 text-sm" style={{ borderColor: "var(--border)" }}>
                      {pt ? "A tua resposta" : "Your answer"}: <strong>{result.evaluation.displayName}</strong> · <span className="font-semibold tabular-nums">{(result.evaluation.estimatedProbability * 100).toFixed(1)}%</span>
                    </p>
                  )}
                </div>
                <div className="mt-6 border-t pt-5" style={{ borderColor: "var(--border)" }}>
                  <p data-testid="daily-share-text" className="whitespace-pre-line rounded-lg border px-3 py-3 text-xs font-medium leading-5 tabular-nums" style={{ borderColor: "var(--border)", color: "var(--ink-secondary)" }}>{result.shareText}</p>
                  <button type="button" onClick={copyResult} className="primary-button focus-ring mt-3 w-full rounded-xl px-5 py-3 text-sm font-bold">
                    {copied ? (pt ? "Copiado!" : "Copied!") : (pt ? "Copiar resultado" : "Copy Result")}
                  </button>
                  {error && <p className="mt-2 text-sm" style={{ color: "var(--invalid-fg)" }} role="alert">{error}</p>}
                  <p className="mt-4 text-center text-xs font-medium tabular-nums" style={{ color: "var(--muted)" }}>{countdownText(locale)}<span className="hidden">{nowTick}</span></p>
                </div>
              </div>
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}

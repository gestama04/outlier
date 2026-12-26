"use client";

import Link from "next/link";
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

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const LOCALE_STORAGE_KEY = "outlier_locale";
const PLAYER_STORAGE_KEY = "outlier_player_token";

const copy = {
  en: {
    back: "Outlier",
    daily: "Daily challenge",
    goal: "Think of a valid answer under 10%",
    loading: "Loading today's challenge…",
    answerPlaceholder: "Your answer",
    submit: "Lock in answer",
    submitting: "Checking your answer…",
    today: "Today's prompt",
    count: "valid answers so far",
    retry: "Try again",
    rateLimit: "That's a lot of guesses. Please wait a minute before trying again.",
    common: "COMMON",
    uncommon: "UNCOMMON",
    outlier: "OUTLIER",
    invalid: "INVALID",
    estimate: "Estimated crowd share",
    score: "Score",
    matched: "Matched answer",
    noMatch: "No catalog match",
    crowd: "The crowd",
    noCrowd: "Be the first to add an answer to the crowd.",
    copyResult: "Copy Result",
    copied: "Copied!",
    copyError: "Could not copy the result.",
    dailyPlayed: "You've already played today's challenge.",
    error: "We couldn't load today's challenge. Check your connection and try again.",
    coming: "More game modes coming soon"
  },
  pt: {
    back: "Outlier",
    daily: "Desafio diário",
    goal: "Pensa numa resposta válida abaixo de 10%",
    loading: "A carregar o desafio de hoje…",
    answerPlaceholder: "A tua resposta",
    submit: "Confirmar resposta",
    submitting: "A verificar a tua resposta…",
    today: "Pergunta de hoje",
    count: "respostas válidas até agora",
    retry: "Tentar novamente",
    rateLimit: "Muitas tentativas. Espera um minuto antes de tentar novamente.",
    common: "COMUM",
    uncommon: "INVULGAR",
    outlier: "FORA DA CURVA",
    invalid: "INVÁLIDA",
    estimate: "Estimativa da multidão",
    score: "Pontuação",
    matched: "Resposta encontrada",
    noMatch: "Sem correspondência no catálogo",
    crowd: "A multidão",
    noCrowd: "Sê a primeira pessoa a adicionar uma resposta à multidão.",
    copyResult: "Copiar resultado",
    copied: "Copiado!",
    copyError: "Não foi possível copiar o resultado.",
    dailyPlayed: "Já jogaste o desafio de hoje.",
    error: "Não foi possível carregar o desafio de hoje. Verifica a ligação e tenta novamente.",
    coming: "Em breve, mais modos de jogo"
  }
} satisfies Record<Locale, Record<string, string>>;

const tierLabels: Record<Locale, Record<RarityTier, string>> = {
  en: {
    OUTLIER: copy.en.outlier,
    UNCOMMON: copy.en.uncommon,
    COMMON: copy.en.common,
    INVALID: copy.en.invalid
  },
  pt: {
    OUTLIER: copy.pt.outlier,
    UNCOMMON: copy.pt.uncommon,
    COMMON: copy.pt.common,
    INVALID: copy.pt.invalid
  }
};

function readLocale(): Locale {
  const queryLocale = new URLSearchParams(window.location.search).get("locale");
  if (queryLocale === "pt" || queryLocale === "en") {
    return queryLocale;
  }
  const savedLocale = window.localStorage.getItem(LOCALE_STORAGE_KEY);
  return savedLocale === "pt" ? "pt" : "en";
}

function errorMessage(response: Response, locale: Locale): string {
  if (response.status === 429) {
    return copy[locale].rateLimit;
  }
  return copy[locale].error;
}

function TierBadge({ tier, locale }: { tier: RarityTier; locale: Locale }) {
  const color = {
    OUTLIER: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
    UNCOMMON: "border-cyan-400/40 bg-cyan-400/10 text-cyan-300",
    COMMON: "border-amber-400/40 bg-amber-400/10 text-amber-300",
    INVALID: "border-rose-400/40 bg-rose-400/10 text-rose-300"
  }[tier];

  return (
    <span
      className={`inline-flex rounded-full border px-3 py-1 text-xs font-bold tracking-[0.16em] ${color}`}
    >
      {tierLabels[locale][tier]}
    </span>
  );
}

function ResultCard({
  result,
  locale
}: {
  result: DailySubmissionResult;
  locale: Locale;
}) {
  const text = copy[locale];
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const percentage = result.evaluation.estimatedProbability * 100;

  async function copyResult() {
    try {
      await navigator.clipboard.writeText(result.shareText);
      setCopied(true);
      setCopyFailed(false);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopyFailed(true);
    }
  }

  return (
    <section
      aria-live="polite"
      className="mt-6 w-full rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TierBadge tier={result.evaluation.tier} locale={locale} />
        <p className="text-sm text-white/45">
          {result.totalValidSubmissions} {text.count}
        </p>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl bg-black/20 p-4">
          <p className="text-xs uppercase tracking-widest text-white/45">
            {text.estimate}
          </p>
          <p className="mt-2 text-3xl font-bold">
            {percentage.toFixed(1)}%
          </p>
        </div>
        <div className="rounded-xl bg-black/20 p-4">
          <p className="text-xs uppercase tracking-widest text-white/45">
            {text.score}
          </p>
          <p className="mt-2 text-3xl font-bold">
            {result.evaluation.score} <span className="text-white/35">/ 100</span>
          </p>
        </div>
      </div>
      <div className="mt-5">
        <p className="text-xs uppercase tracking-widest text-white/45">
          {text.matched}
        </p>
        <p className="mt-1 font-medium">
          {result.evaluation.displayName ?? text.noMatch}
        </p>
      </div>
      <div className="mt-6">
        <h2 className="text-sm font-semibold text-white/80">{text.crowd}</h2>
        {result.crowdComparison.length > 0 ? (
          <ul className="mt-3 space-y-3">
            {result.crowdComparison.map((stat) => (
              <li key={stat.displayName}>
                <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                  <span className="truncate text-white/75">{stat.displayName}</span>
                  <span className="shrink-0 text-white/45">
                    {(stat.estimatedProbability * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-violet-400"
                    style={{
                      width: `${Math.max(3, stat.estimatedProbability * 100)}%`
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-white/45">{text.noCrowd}</p>
        )}
      </div>
      <button
        className="mt-6 w-full rounded-xl bg-violet-500 px-5 py-3 font-semibold transition hover:bg-violet-400"
        onClick={copyResult}
        type="button"
      >
        {copied ? text.copied : text.copyResult}
      </button>
      {copyFailed && (
        <p className="mt-2 text-sm text-rose-300" role="alert">
          {text.copyError}
        </p>
      )}
    </section>
  );
}

export default function DailyPage() {
  const [locale, setLocale] = useState<Locale>("en");
  const [localeReady, setLocaleReady] = useState(false);
  const [challenge, setChallenge] = useState<DailyChallengeResponse | null>(
    null
  );
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<DailySubmissionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const text = copy[locale];

  useEffect(() => {
    const preferredLocale = readLocale();
    window.localStorage.setItem(LOCALE_STORAGE_KEY, preferredLocale);
    setLocale(preferredLocale);
    setLocaleReady(true);
  }, []);

  useEffect(() => {
    if (!localeReady) {
      return;
    }
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError("");
    setChallenge(null);
    setResult(null);
    const playerToken = window.localStorage.getItem(PLAYER_STORAGE_KEY);
    const headers = new Headers();
    if (playerToken) {
      headers.set("x-player-token", playerToken);
    }
    void fetch(`${API_URL}/daily?locale=${locale}`, {
      headers,
      credentials: "include",
      signal: controller.signal
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(errorMessage(response, locale));
        }
        const issuedToken = response.headers.get("x-player-token");
        if (issuedToken) {
          window.localStorage.setItem(PLAYER_STORAGE_KEY, issuedToken);
        }
        const dailyChallenge = DailyChallengeResponseSchema.parse(
          await response.json()
        );
        setChallenge(dailyChallenge);
        setResult(dailyChallenge.existingSubmission);
      })
      .catch((cause: unknown) => {
        if (
          !active ||
          (cause instanceof DOMException && cause.name === "AbortError")
        ) {
          return;
        }
        setError(cause instanceof Error ? cause.message : text.error);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [locale, localeReady, retryCount, text.error]);

  async function submitAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge || submitting || result) {
      return;
    }
    setSubmitting(true);
    setError("");
    const playerToken = window.localStorage.getItem(PLAYER_STORAGE_KEY);
    const headers = new Headers({ "content-type": "application/json" });
    if (playerToken) {
      headers.set("x-player-token", playerToken);
    }
    try {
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
      if (!response.ok) {
        throw new Error(errorMessage(response, locale));
      }
      const issuedToken = response.headers.get("x-player-token");
      if (issuedToken) {
        window.localStorage.setItem(PLAYER_STORAGE_KEY, issuedToken);
      }
      const submission = DailySubmissionResultSchema.parse(
        await response.json()
      );
      setChallenge((current) =>
        current
          ? {
              ...current,
              totalValidSubmissions: submission.totalValidSubmissions
            }
          : current
      );
      setResult(submission);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text.error);
    } finally {
      setSubmitting(false);
    }
  }

  function switchLocale() {
    const nextLocale = locale === "en" ? "pt" : "en";
    window.localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
    const url = new URL(window.location.href);
    url.searchParams.set("locale", nextLocale);
    window.history.replaceState(null, "", url);
    setLocale(nextLocale);
  }

  return (
    <main className="min-h-screen px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-2xl">
        <header className="flex items-center justify-between">
          <Link
            className="text-sm font-semibold text-white/65 transition hover:text-white"
            href="/"
          >
            ← {text.back}
          </Link>
          <button
            className="rounded-full border border-white/20 px-4 py-2 text-sm text-white/70 transition hover:border-white/50 hover:text-white"
            onClick={switchLocale}
            type="button"
            aria-label={`Switch language. Current language: ${locale.toUpperCase()}`}
          >
            {locale.toUpperCase()}
          </button>
        </header>

        <section className="mt-10 text-center sm:mt-14">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-violet-300">
            {text.daily}
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-5xl">
            {text.goal}
          </h1>
        </section>

        {loading ? (
          <p className="mt-12 text-center text-white/55" role="status">
            {text.loading}
          </p>
        ) : error && !challenge ? (
          <div className="mt-10 rounded-2xl border border-rose-400/20 bg-rose-400/5 p-5 text-center">
            <p className="text-rose-200" role="alert">{error}</p>
            <button
              className="mt-4 rounded-lg border border-white/20 px-4 py-2 text-sm hover:border-white/50"
              onClick={() => setRetryCount((current) => current + 1)}
              type="button"
            >
              {text.retry}
            </button>
          </div>
        ) : challenge ? (
          <section className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:mt-10 sm:p-8">
            <p className="text-xs uppercase tracking-widest text-white/45">
              {text.today}
            </p>
            <h2 className="mt-2 text-2xl font-semibold sm:text-3xl">
              {challenge.prompt}
            </h2>
            <p className="mt-3 text-sm text-white/45">
              {challenge.totalValidSubmissions} {text.count}
            </p>

            {result ? (
              <>
                <p className="mt-5 text-sm text-white/55">{text.dailyPlayed}</p>
                <ResultCard result={result} locale={locale} />
              </>
            ) : (
              <form className="mt-7" onSubmit={submitAnswer}>
                <label className="sr-only" htmlFor="daily-answer">
                  {text.answerPlaceholder}
                </label>
                <input
                  autoComplete="off"
                  className="w-full rounded-xl border border-white/15 bg-black/25 px-4 py-4 text-base text-white outline-none transition placeholder:text-white/35 focus:border-violet-400"
                  disabled={submitting}
                  id="daily-answer"
                  maxLength={100}
                  onChange={(event) => setAnswer(event.target.value)}
                  placeholder={text.answerPlaceholder}
                  required
                  value={answer}
                />
                <button
                  className="mt-3 w-full rounded-xl bg-violet-500 px-5 py-4 font-semibold transition hover:bg-violet-400 disabled:cursor-wait disabled:opacity-60"
                  disabled={submitting || answer.trim().length === 0}
                  type="submit"
                >
                  {submitting ? text.submitting : text.submit}
                </button>
              </form>
            )}
            {error && challenge && !result && (
              <p className="mt-4 text-sm text-rose-300" role="alert">
                {error}
              </p>
            )}
          </section>
        ) : null}
        <p className="mt-8 text-center text-xs text-white/30">{text.coming}</p>
      </div>
    </main>
  );
}

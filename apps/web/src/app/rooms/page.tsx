"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { Locale } from "@outlier/contracts";
import SiteHeader from "../../components/SiteHeader";
import {
  ensurePlayerToken,
  PLAYER_TOKEN_STORAGE_KEY
} from "../../lib/player-session";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const NICKNAME_KEY = "outlier_nickname";

function extractRoomCode(value: string): string {
  const trimmed = value.trim();
  const inviteCode = trimmed.match(/(?:^|\/)rooms\/([A-Z2-9]{4})\/?(?:[?#].*)?$/i)?.[1];
  return (inviteCode ?? trimmed).toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 4);
}

export default function RoomsPage() {
  const [locale, setLocale] = useState<Locale>("en");
  const [nickname, setNickname] = useState("");
  const [joinNickname, setJoinNickname] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [roomLocale, setRoomLocale] = useState<Locale>("en");
  const [rounds, setRounds] = useState(5);
  const [timer, setTimer] = useState(30);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const pt = locale === "pt";

  useEffect(() => {
    const saved = window.localStorage.getItem("outlier_locale");
    const preferred = saved === "pt" ? "pt" : "en";
    setLocale(preferred);
    setRoomLocale(preferred);
    setNickname(window.localStorage.getItem(NICKNAME_KEY) ?? "");
    setJoinNickname(window.localStorage.getItem(NICKNAME_KEY) ?? "");
  }, []);

  async function createRoom(event: FormEvent) {
    event.preventDefault();
    setError("");
    setCreating(true);
    try {
      window.localStorage.setItem(NICKNAME_KEY, nickname);
      const token = await ensurePlayerToken();
      const headers = new Headers({
        "content-type": "application/json",
        "x-player-token": token
      });
      const response = await fetch(`${API_URL}/rooms`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          nickname,
          locale: roomLocale,
          totalRounds: rounds,
          roundDurationSec: timer
        })
      });
      if (!response.ok) throw new Error(pt ? "Não foi possível criar a sala." : "Could not create the room.");
      const issued = response.headers.get("x-player-token");
      if (issued) window.localStorage.setItem(PLAYER_TOKEN_STORAGE_KEY, issued);
      const data = await response.json() as { code: string };
      window.location.assign(`/rooms/${data.code}`);
    } catch {
      setError(pt ? "Não foi possível criar a sala." : "Could not create the room.");
      setCreating(false);
    }
  }

  async function joinRoom(event: FormEvent) {
    event.preventDefault();
    window.localStorage.setItem(NICKNAME_KEY, joinNickname);
    const code = roomCode.trim().toUpperCase();
    if (/^[A-Z2-9]{4}$/.test(code)) {
      setError("");
      setJoining(true);
      try {
        await ensurePlayerToken();
        window.location.assign(`/rooms/${code}`);
      } catch {
        setError(pt
          ? "Não foi possível iniciar a sessão. Tenta novamente."
          : "Could not start your session. Please try again.");
        setJoining(false);
      }
    } else {
      setError(pt ? "Introduz um código de 4 caracteres." : "Enter a 4-character room code.");
    }
  }

  return (
    <main className="min-h-screen">
      <SiteHeader locale={locale} onLocaleChange={setLocale} />
      <div className="mx-auto max-w-4xl px-5 pb-16 pt-8">
        <div className="text-center">
          <p className="text-[11px] font-bold tracking-[0.18em]" style={{ color: "var(--accent)" }}>{pt ? "MULTIJOGADOR EM TEMPO REAL" : "REAL-TIME MULTIPLAYER"}</p>
          <h1 className="font-display mt-3 text-4xl font-extrabold tracking-tight sm:text-5xl">{pt ? "Salas ao vivo" : "Live Rooms"}</h1>
        </div>
        {error && <p className="surface mt-5 rounded-xl p-3 text-center text-sm" style={{ color: "var(--invalid-fg)" }} role="alert">{error}</p>}
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <form onSubmit={createRoom} className="surface flex flex-col rounded-2xl p-5 sm:p-7">
            <h2 className="font-display text-2xl font-bold">{pt ? "Criar Sala" : "Create Room"}</h2>
            <label className="mt-5 block text-sm font-bold">{pt ? "Nome" : "Nickname"}
              <input required minLength={2} maxLength={20} value={nickname} onChange={(event) => setNickname(event.target.value)} className="focus-ring mt-2 w-full rounded-xl border bg-transparent px-4 py-3" style={{ borderColor: "var(--border)" }} />
            </label>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="text-sm font-bold">{pt ? "Idioma" : "Language"}
                <select value={roomLocale} onChange={(event) => setRoomLocale(event.target.value as Locale)} className="focus-ring mt-2 w-full rounded-xl border bg-[var(--surface)] px-3 py-3" style={{ borderColor: "var(--border)" }}>
                  <option value="pt">PT</option><option value="en">EN</option>
                </select>
              </label>
              <label className="text-sm font-bold">{pt ? "Rondas" : "Rounds"}
                <select value={rounds} onChange={(event) => setRounds(Number(event.target.value))} className="focus-ring mt-2 w-full rounded-xl border bg-[var(--surface)] px-3 py-3" style={{ borderColor: "var(--border)" }}>
                  <option value={3}>3</option><option value={5}>5</option><option value={7}>7</option><option value={10}>10</option><option value={15}>15</option><option value={20}>20</option>
                </select>
              </label>
            </div>
            <label className="mt-4 block text-sm font-bold">{pt ? "Tempo" : "Timer"}
              <select value={timer} onChange={(event) => setTimer(Number(event.target.value))} className="focus-ring mt-2 w-full rounded-xl border bg-[var(--surface)] px-3 py-3" style={{ borderColor: "var(--border)" }}>
                <option value={20}>20s</option><option value={30}>30s</option><option value={45}>45s</option>
              </select>
            </label>
            <button disabled={creating || nickname.trim().length < 2} className="primary-button focus-ring mt-5 w-full rounded-xl px-5 py-4 text-sm font-bold disabled:opacity-50">
              {creating ? (pt ? "A criar…" : "Creating…") : (pt ? "Criar Sala" : "Create Room")} <span aria-hidden="true">→</span>
            </button>
          </form>
          <form onSubmit={joinRoom} className="surface flex flex-col rounded-2xl p-5 sm:p-7">
            <h2 className="font-display text-2xl font-bold">{pt ? "Entrar numa Sala" : "Join Room"}</h2>
            <label className="mt-5 block text-sm font-bold">{pt ? "Código da sala" : "Room code"}
              <input value={roomCode} onChange={(event) => setRoomCode(extractRoomCode(event.target.value))} className="font-mono focus-ring mt-2 w-full rounded-xl border bg-transparent px-4 py-4 text-center text-3xl tracking-[0.35em]" style={{ borderColor: "var(--border)" }} placeholder="XXXX" />
            </label>
            <label className="mt-4 block text-sm font-bold">{pt ? "Nome" : "Nickname"}
              <input required minLength={2} maxLength={20} value={joinNickname} onChange={(event) => setJoinNickname(event.target.value)} className="focus-ring mt-2 w-full rounded-xl border bg-transparent px-4 py-3" style={{ borderColor: "var(--border)" }} />
            </label>
            <button disabled={joining || roomCode.length !== 4 || joinNickname.trim().length < 2} className="primary-button focus-ring mt-6 w-full rounded-xl px-5 py-4 text-sm font-bold disabled:opacity-50 md:mt-auto">
              {joining ? (pt ? "A entrar…" : "Joining…") : (pt ? "Entrar" : "Join")} <span aria-hidden="true">→</span>
            </button>
            <Link href="/" className="mt-4 block text-center text-xs font-bold" style={{ color: "var(--muted)" }}>{pt ? "Voltar à página inicial" : "Back home"}</Link>
          </form>
        </div>
      </div>
    </main>
  );
}

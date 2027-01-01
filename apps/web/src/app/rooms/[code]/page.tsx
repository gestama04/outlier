"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { io, type Socket } from "socket.io-client";
import { RoomStateSchema } from "@outlier/contracts";
import type { Locale, RarityTier, RoomState } from "@outlier/contracts";
import SiteHeader from "../../../components/SiteHeader";
import {
  ensurePlayerToken,
  PLAYER_TOKEN_STORAGE_KEY
} from "../../../lib/player-session";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const NICKNAME_KEY = "outlier_nickname";

type Ack = { ok: true; room: RoomState } | { ok: false; error: string };

function roomErrorMessage(error: string, pt: boolean): string {
  const messages: Record<string, [string, string]> = {
    INVALID_PLAYER_TOKEN: [
      "A sessão expirou. Não foi possível voltar a entrar na sala.",
      "Your session expired. We could not rejoin the room."
    ],
    INVALID_ROOM_JOIN: [
      "Não foi possível entrar na sala. Verifica o nome e o código.",
      "Could not join the room. Check the nickname and room code."
    ],
    ROOM_NOT_FOUND: ["Sala não encontrada.", "Room not found."],
    ROOM_IN_PROGRESS: ["O jogo já começou.", "The game has already started."],
    ROOM_FULL: ["A sala está cheia.", "The room is full."],
    HOST_ONLY: [
      "Só o anfitrião pode fazer isso.",
      "Only the host can do that."
    ],
    ROOM_NOT_IN_LOBBY: [
      "Esta ação só está disponível no lobby.",
      "This action is only available in the lobby."
    ],
    NEED_TWO_PLAYERS: [
      "São necessários pelo menos dois jogadores.",
      "At least two players are required."
    ],
    NO_CHALLENGES: [
      "Não há desafios disponíveis neste momento.",
      "No challenges are available right now."
    ],
    INVALID_ROOM_ANSWER: [
      "Não foi possível enviar a resposta.",
      "Could not submit the answer."
    ],
    ROUND_NOT_ACTIVE: [
      "Esta ronda já não está ativa.",
      "This round is no longer active."
    ]
  };
  return messages[error]?.[pt ? 0 : 1] ??
    (pt ? "Ocorreu um erro na sala. Tenta novamente." : "Something went wrong in the room. Please try again.");
}

function isInvalidPlayerTokenError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("INVALID_PLAYER_TOKEN");
}

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const code = String(params.code).toUpperCase();
  const [locale, setLocale] = useState<Locale>("en");
  const [room, setRoom] = useState<RoomState | null>(null);
  const [nickname, setNickname] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<"code" | "invite" | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [, setCountdownTick] = useState(0);
  const socketRef = useRef<Socket | null>(null);
  const joinSocketRef = useRef<((nickname: string) => void) | null>(null);
  const joinNicknameRef = useRef("");
  const submittedRoundRef = useRef("");
  const serverOffsetRef = useRef(0);
  const pt = locale === "pt";
  const ptRef = useRef(pt);
  ptRef.current = pt;

  useEffect(() => {
    const savedLocale = window.localStorage.getItem("outlier_locale");
    setLocale(savedLocale === "pt" ? "pt" : "en");
    setNickname(window.localStorage.getItem(NICKNAME_KEY) ?? "");
  }, []);

  useEffect(() => {
    let cancelled = false;
    let recoveryAttempted = false;

    function handleJoinAck(ack: Ack, socket: Socket, playerNickname: string) {
      if (cancelled) return;
      if (ack.ok) {
        setRoom(ack.room);
        setError("");
        return;
      }
      if (ack.error === "INVALID_PLAYER_TOKEN") {
        void recoverSession(socket, playerNickname);
        return;
      }
      setError(roomErrorMessage(ack.error, ptRef.current));
    }

    function joinSocket(socket: Socket, playerNickname: string) {
      joinNicknameRef.current = playerNickname;
      socket.emit("room:join", { code, nickname: playerNickname }, (ack: Ack) => {
        handleJoinAck(ack, socket, playerNickname);
      });
    }

    async function recoverSession(socket: Socket, playerNickname: string) {
      if (recoveryAttempted) {
        socket.disconnect();
        setReconnecting(false);
        setError(roomErrorMessage("INVALID_PLAYER_TOKEN", ptRef.current));
        return;
      }
      recoveryAttempted = true;
      joinNicknameRef.current = playerNickname;
      setError("");
      setReconnecting(true);
      socket.disconnect();
      try {
        const token = await ensurePlayerToken(true);
        if (cancelled) return;
        socket.auth = { playerToken: token };
        socket.connect();
      } catch {
        if (cancelled) return;
        setReconnecting(false);
        setError(ptRef.current
          ? "Não foi possível renovar a sessão. Verifica a ligação e tenta novamente."
          : "Could not refresh your session. Check your connection and try again.");
      }
    }

    async function prepareIdentity() {
      try {
        const token = await ensurePlayerToken();
        if (cancelled) return;
        const metadata = await fetch(`${API_URL}/rooms/${code}`, { credentials: "include" });
        if (cancelled) return;
        if (!metadata.ok) {
          setError(roomErrorMessage("ROOM_NOT_FOUND", ptRef.current));
          return;
        }
        const savedNickname = window.localStorage.getItem(NICKNAME_KEY) ?? "";
        joinNicknameRef.current = savedNickname.trim().length >= 2 ? savedNickname : "";
        const socket = io(API_URL, {
          auth: { playerToken: token },
          transports: ["websocket", "polling"]
        });
        socketRef.current = socket;
        joinSocketRef.current = (playerNickname) => joinSocket(socket, playerNickname);
        socket.on("connect", () => {
          setReconnecting(false);
          if (joinNicknameRef.current) {
            joinSocket(socket, joinNicknameRef.current);
          }
        });
        socket.on("connect_error", (cause: Error) => {
          if (isInvalidPlayerTokenError(cause)) {
            void recoverSession(socket, joinNicknameRef.current);
          } else {
            setReconnecting(false);
            setError(ptRef.current
              ? "Não foi possível ligar à sala. Verifica a ligação e tenta novamente."
              : "Could not connect to the room. Check your connection and try again.");
          }
        });
        socket.on("disconnect", () => setReconnecting(true));
        socket.on("room:state", (payload: unknown) => {
          try {
            const state = RoomStateSchema.parse(payload);
            serverOffsetRef.current = Date.parse(state.serverNow) - Date.now();
            setRoom(state);
            setLocale(state.settings.locale);
          } catch {
            setError(ptRef.current ? "Não foi possível sincronizar a sala." : "Could not synchronize the room.");
          }
        });
      } catch {
        if (cancelled) return;
        setError(ptRef.current
          ? "Não foi possível iniciar a sessão. Tenta novamente."
          : "Could not start your session. Please try again.");
      }
    }
    void prepareIdentity();
    return () => {
      cancelled = true;
      socketRef.current?.disconnect();
      socketRef.current = null;
      joinSocketRef.current = null;
    };
  }, [code]);

  useEffect(() => {
    if (!room?.roundEndsAt) return;
    const update = () => setCountdownTick((tick) => tick + 1);
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [room?.roundEndsAt]);

  const me = useMemo(() => room?.players.find((player) => {
    const token = typeof window === "undefined"
      ? null
      : window.localStorage.getItem(PLAYER_TOKEN_STORAGE_KEY);
    return token ? token.split(".")[0] === player.playerId : false;
  }), [room]);
  const podiumPlayers = room?.phase === "FINISHED"
    ? [...room.players].sort((a, b) => b.score - a.score)
    : [];
  const firstPlaceScore = podiumPlayers[0]?.score ?? 0;
  const firstPlacePlayers = firstPlaceScore > 0
    ? podiumPlayers.filter((player) => player.score === firstPlaceScore)
    : [];
  const meIsFirst = Boolean(
    me && firstPlacePlayers.some((player) => player.playerId === me.playerId)
  );
  const meTiedForFirst = meIsFirst && firstPlacePlayers.length > 1;
  const connectedPlayers = room?.players.filter((player) => player.connected) ?? [];
  const allConnectedPlayersSubmitted =
    connectedPlayers.length > 0 &&
    connectedPlayers.every((player) => player.hasSubmitted);
  const remainingSeconds =
    room?.phase !== "ANSWERING"
      ? 0
      : room.roundEndsAt
        ? Math.max(
            0,
            Math.ceil(
              (Date.parse(room.roundEndsAt) -
                (Date.now() + serverOffsetRef.current)) /
                1000
            )
          )
        : room.settings.roundDurationSec;
  const countdownExpired = Boolean(
    room?.roundEndsAt &&
    remainingSeconds === 0 &&
    Date.parse(room.roundEndsAt) <= Date.now() + serverOffsetRef.current
  );
  const isEvaluatingAnswers =
    room?.phase === "ANSWERING" &&
    (allConnectedPlayersSubmitted || countdownExpired);

  function join(event: FormEvent) {
    event.preventDefault();
    if (!socketRef.current || nickname.trim().length < 2) return;
    window.localStorage.setItem(NICKNAME_KEY, nickname);
    joinNicknameRef.current = nickname;
    if (socketRef.current.connected) joinSocketRef.current?.(nickname);
  }

  function emit(action: "room:start" | "room:next" | "room:rematch", acknowledge?: (ack: Ack) => void) {
    socketRef.current?.emit(action, { code }, (ack: Ack) => {
      if (!ack.ok) setError(roomErrorMessage(ack.error, pt));
      else setError("");
      acknowledge?.(ack);
    });
  }

  function submitAnswer(event: FormEvent) {
    event.preventDefault();
    submitCurrentAnswer(answer);
  }

  function submitCurrentAnswer(draft: string) {
    const submissionKey = room
      ? `${room.code}:${room.currentRound}:${room.roundEndsAt ?? ""}`
      : "";
    if (
      !room ||
      room.phase !== "ANSWERING" ||
      !draft.trim() ||
      !socketRef.current ||
      me?.hasSubmitted ||
      submittedRoundRef.current === submissionKey
    ) return;
    submittedRoundRef.current = submissionKey;
    socketRef.current.emit("room:submit", { code, round: room.currentRound, answer: draft }, (ack: Ack) => {
      if (!ack.ok) {
        if (ack.error !== "ROUND_NOT_ACTIVE") setError(roomErrorMessage(ack.error, pt));
      }
      else setAnswer("");
    });
  }

  useEffect(() => {
    if (room?.phase === "ANSWERING" && remainingSeconds <= 1 && remainingSeconds > 0 && answer.trim()) {
      submitCurrentAnswer(answer);
    }
  }, [answer, me?.hasSubmitted, room?.currentRound, room?.phase, room?.roundEndsAt, remainingSeconds]);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      setCopied(null);
      setError(pt ? "Não foi possível copiar o código." : "Could not copy the code.");
      return;
    }
    setError("");
    setCopied("code");
    window.setTimeout(() => setCopied(null), 1800);
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/rooms/${code}`);
    } catch {
      setCopied(null);
      setError(pt ? "Não foi possível copiar o convite." : "Could not copy the invite.");
      return;
    }
    setError("");
    setCopied("invite");
    window.setTimeout(() => setCopied(null), 1800);
  }

  function revealTone(tier: RarityTier) {
    if (tier === "OUTLIER") return { foreground: "var(--outlier-fg)", background: "var(--outlier-bg)" };
    if (tier === "UNCOMMON") return { foreground: "var(--uncommon-fg)", background: "var(--uncommon-bg)" };
    if (tier === "COMMON") return { foreground: "var(--common-fg)", background: "var(--common-bg)" };
    return { foreground: "var(--invalid-fg)", background: "var(--invalid-bg)" };
  }

  return (
    <main className="min-h-screen">
      <SiteHeader locale={locale} onLocaleChange={setLocale} />
      {reconnecting && (
        <div className="mx-auto max-w-4xl px-5"><p className="surface rounded-xl px-4 py-2 text-center text-sm" role="status">{pt ? "A reconectar…" : "Reconnecting…"}</p></div>
      )}
      <div className="mx-auto max-w-4xl px-5 pb-16 pt-5">
        {error && <p className="surface mb-4 rounded-xl p-3 text-center text-sm" style={{ color: "var(--invalid-fg)" }} role="alert">{error}</p>}
        {!room && (
          <section className="surface mx-auto mt-16 max-w-md rounded-2xl p-6 text-center">
            <p className="text-xs font-bold tracking-widest" style={{ color: "var(--muted)" }}>{pt ? "SALA" : "ROOM"} <span className="font-mono">{code}</span></p>
            <h1 className="font-display mt-3 text-3xl font-bold">{pt ? "Entrar na sala" : "Join Room"} {code}</h1>
            <form onSubmit={join} className="mt-5">
              <input autoFocus required minLength={2} maxLength={20} value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder={pt ? "O teu nome" : "Your nickname"} className="focus-ring w-full rounded-xl border bg-transparent px-4 py-3" style={{ borderColor: "var(--border)" }} />
              <button className="primary-button focus-ring mt-3 w-full rounded-xl px-5 py-4 text-sm font-bold">{pt ? "Entrar na Sala" : "Join Room"} →</button>
            </form>
          </section>
        )}
        {room && (
          <>
            {room.phase === "LOBBY" && (
              <section className="mx-auto max-w-2xl">
                <div className="surface rounded-2xl p-5 sm:p-7">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-bold tracking-widest" style={{ color: "var(--muted)" }}>{pt ? "CÓDIGO DA SALA" : "ROOM CODE"}</p>
                      <button onClick={copyCode} aria-label={pt ? "Copiar código da sala" : "Copy room code"} className="font-mono mt-1 text-5xl font-bold tracking-[0.18em]">
                        {room.code}
                      </button>
                      {copied === "code" && <p className="text-xs" role="status">{pt ? "Código copiado!" : "Code copied!"}</p>}
                    </div>
                    <button onClick={copyInvite} className="focus-ring rounded-xl border px-4 py-3 text-sm font-bold" style={{ borderColor: "var(--border)" }}>{copied === "invite" ? (pt ? "Copiado!" : "Copied!") : (pt ? "Copiar link de convite" : "Copy Invite Link")}</button>
                  </div>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <span className="surface rounded-full px-3 py-1.5 text-xs font-bold">{room.settings.locale.toUpperCase()}</span>
                    <span className="surface rounded-full px-3 py-1.5 text-xs font-bold">{room.totalRounds} {pt ? "rondas" : "rounds"}</span>
                    <span className="surface rounded-full px-3 py-1.5 text-xs font-bold">{room.settings.roundDurationSec}s</span>
                  </div>
                  <h2 className="font-display mt-7 text-xl font-bold">{pt ? "Jogadores" : "Players"} · {room.players.length}/12</h2>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {room.players.map((player) => (
                      <div key={player.playerId} className="flex items-center gap-3 rounded-xl border p-3" style={{ borderColor: "var(--border)" }}>
                        <span className="grid h-10 w-10 place-items-center rounded-full font-display font-bold" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>{player.nickname.slice(0, 2).toUpperCase()}</span>
                        <div className="min-w-0"><p className="truncate text-sm font-bold">{player.nickname}{player.isHost ? ` · ${pt ? "Anfitrião" : "Host"} ♛` : ""}</p><p className="text-xs" style={{ color: player.connected ? "var(--uncommon-fg)" : "var(--muted)" }}>● {player.connected ? (pt ? "online" : "online") : (pt ? "offline" : "offline")}</p></div>
                      </div>
                    ))}
                  </div>
                  {me?.isHost ? (
                    <div className="mt-6">
                      <button onClick={() => emit("room:start")} disabled={room.players.filter((player) => player.connected).length < 2} className="primary-button focus-ring w-full rounded-xl px-5 py-4 text-sm font-bold disabled:opacity-50">{pt ? "Começar jogo" : "Start Game"} →</button>
                      {room.players.filter((player) => player.connected).length < 2 && <p className="mt-2 text-center text-xs" style={{ color: "var(--muted)" }}>{pt ? "Precisa de pelo menos 2 jogadores — convida um amigo." : "Need at least 2 players — invite a friend or open an incognito tab."}</p>}
                    </div>
                  ) : <p className="mt-6 text-center text-sm font-bold" style={{ color: "var(--muted)" }}>{pt ? "À espera que o anfitrião comece…" : "Waiting for host to start…"}</p>}
                </div>
              </section>
            )}
            {room.phase === "ANSWERING" && (
              <section className="mx-auto max-w-2xl">
                <div className="flex items-center justify-between"><p className="text-sm font-bold">{pt ? "Ronda" : "Round"} {room.currentRound} / {room.totalRounds}</p><p className={`font-display text-2xl font-bold tabular-nums ${remainingSeconds <= 5 ? "text-red-500" : remainingSeconds <= 10 ? "text-amber-500" : ""}`}>{remainingSeconds}s</p></div>
                <div className="mt-2 h-2 overflow-hidden rounded-full" style={{ background: "var(--border)" }}><div className="h-full rounded-full transition-[width] duration-250" style={{ width: `${room.settings.roundDurationSec ? Math.min(100, remainingSeconds / room.settings.roundDurationSec * 100) : 0}%`, background: remainingSeconds <= 5 ? "var(--invalid-fg)" : remainingSeconds <= 10 ? "#f59e0b" : "var(--accent)" }} /></div>
                <div className="surface mt-5 rounded-2xl p-5 sm:p-8">
                  <p className="text-[11px] font-bold tracking-[0.18em]" style={{ color: "var(--accent)" }}>{pt ? "SUPERA A MULTIDÃO" : "BEAT THE CROWD"}</p>
                  <h1 className="font-display mt-3 text-3xl font-bold leading-tight sm:text-4xl">{room.prompt}</h1>
                  {isEvaluatingAnswers ? (
                    <div className="mt-7 rounded-xl p-5 text-center animate-pulse" role="status" style={{ background: "var(--uncommon-bg)" }}><p className="text-sm font-bold" style={{ color: "var(--muted)" }}>{pt ? "A avaliar respostas..." : "Evaluating answers..."}</p></div>
                  ) : me?.hasSubmitted ? (
                    <div className="mt-7 rounded-xl p-5 text-center" style={{ background: "var(--uncommon-bg)" }}><p className="text-sm font-bold" style={{ color: "var(--uncommon-fg)" }}>✓ {pt ? "Resposta bloqueada — à espera dos outros…" : "Answer locked in — waiting for others…"}</p></div>
                  ) : (
                    <form onSubmit={submitAnswer} className="mt-7">
                      <input autoFocus maxLength={100} value={answer} onChange={(event) => setAnswer(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.form?.requestSubmit(); }} placeholder={pt ? "A tua resposta" : "Your answer"} className="focus-ring w-full rounded-xl border bg-transparent px-4 py-4" style={{ borderColor: "var(--border)" }} />
                      <button disabled={!answer.trim()} className="primary-button focus-ring mt-3 w-full rounded-xl px-5 py-4 text-sm font-bold">{pt ? "Bloquear resposta" : "Lock in answer"} →</button>
                    </form>
                  )}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">{room.players.map((player) => <span key={player.playerId} className="surface rounded-full px-3 py-1.5 text-xs font-bold" style={{ color: player.hasSubmitted ? "var(--uncommon-fg)" : "var(--muted)" }}>{player.hasSubmitted ? "✓" : "○"} {player.nickname}</span>)}</div>
              </section>
            )}
            {room.phase === "REVEAL" && (
              <section className="grid gap-4 md:grid-cols-[1fr_280px]">
                <div>
                  <p className="text-[11px] font-bold tracking-[0.18em]" style={{ color: "var(--accent)" }}>{pt ? "A REVELAÇÃO" : "THE REVEAL"}</p>
                  <h1 className="font-display mt-1 text-3xl font-bold">{pt ? "A multidão fala" : "The crowd speaks"}</h1>
                  <div className="mt-4 space-y-3">
                    {room.reveal?.map((entry, index) => {
                      const tone = revealTone(entry.tier);
                      return (
                        <article key={entry.playerId} className={`surface reveal-card rounded-xl p-4 ${entry.collided ? "clash-shake" : entry.tier === "OUTLIER" ? "outlier-celebrate relative overflow-hidden" : ""}`} style={{ animationDelay: `${index * 90}ms` }}>
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-sm font-bold">{entry.nickname}</p>
                              <p className="mt-1 text-sm" style={{ color: "var(--ink-secondary)" }}>
                                {entry.rawText || (pt ? "Sem resposta" : "No answer")}
                                {entry.displayName && entry.rawText.trim().toLowerCase() !== entry.displayName.trim().toLowerCase() ? ` → ${entry.displayName}` : ""}
                              </p>
                            </div>
                            <p className="font-display text-lg font-bold tabular-nums">+{entry.roundScore}</p>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <span className="rounded-full px-2.5 py-1 text-[10px] font-bold" style={{ background: entry.collided ? "var(--invalid-bg)" : tone.background, color: entry.collided ? "var(--invalid-fg)" : tone.foreground }}>
                              {entry.collided ? (pt ? "EMPATE · 0 pts" : "CLASH · 0 pts") : pt
                                ? ({ OUTLIER: "OUTLIER", UNCOMMON: "INVULGAR", COMMON: "COMUM", INVALID: "INVÁLIDA" } as const)[entry.tier]
                                : entry.tier}
                            </span>
                            {entry.collided && <span className="text-xs" style={{ color: "var(--invalid-fg)" }}>{entry.collidedWith.join(", ")}</span>}
                            {entry.valid && <span className="text-xs" style={{ color: "var(--muted)" }}>{(entry.estimatedProbability * 100).toFixed(1)}%</span>}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  {me?.isHost && (
                    <button onClick={() => emit("room:next")} className="primary-button focus-ring mt-5 w-full rounded-xl px-5 py-4 text-sm font-bold">
                      {room.currentRound >= room.totalRounds ? (pt ? "Ver pódio final" : "See Final Podium") : (pt ? "Próxima ronda" : "Next Round")} →
                    </button>
                  )}
                </div>
                <aside className="surface h-fit rounded-2xl p-4"><h2 className="font-display font-bold">{pt ? "Tabela ao vivo" : "Live Leaderboard"}</h2><div className="mt-3 space-y-2">{[...room.players].sort((a, b) => b.score - a.score).map((player, index) => <div key={player.playerId} className="flex items-center justify-between border-t py-2 text-sm" style={{ borderColor: "var(--border)" }}><span>{index + 1}. {player.nickname}</span><span className="font-semibold tabular-nums">{player.score}</span></div>)}</div></aside>
              </section>
            )}
            {room.phase === "FINISHED" && (
              <section className="mx-auto max-w-xl text-center">
                <p className="text-[11px] font-bold tracking-[0.18em]" style={{ color: "var(--accent)" }}>{pt ? "RESULTADO FINAL" : "FINAL PODIUM"}</p>
                <h1 className="font-display mt-2 text-4xl font-extrabold">{pt ? "Pódio" : "Podium"}</h1>
                {meIsFirst && <p className="mt-4 rounded-xl border px-4 py-3 text-sm font-bold" role="status" style={{ borderColor: "var(--outlier-fg)", background: "var(--outlier-bg)", color: "var(--outlier-fg)" }}>{pt ? meTiedForFirst ? "Empataste no primeiro lugar!" : "Venceste a partida!" : meTiedForFirst ? "You tied for first!" : "You won the match!"}</p>}
                <div className="surface mt-5 rounded-2xl p-5">{podiumPlayers.map((player, index) => {
                  const isFirstPlace = firstPlaceScore > 0 && player.score === firstPlaceScore;
                  return <div key={player.playerId} className={`flex items-center justify-between py-4 ${isFirstPlace ? "outlier-celebrate relative overflow-hidden rounded-xl border px-3" : "border-b last:border-0"}`} style={{ borderColor: isFirstPlace ? "var(--outlier-fg)" : "var(--border)", background: isFirstPlace ? "var(--outlier-bg)" : undefined }}><span className="font-bold">{index === 0 ? "♛ " : ""}{index + 1}. {player.nickname}</span><span className="font-display text-xl font-bold tabular-nums">{player.score}</span></div>;
                })}</div>
                {me?.isHost && <button onClick={() => emit("room:rematch")} className="primary-button focus-ring mt-5 w-full rounded-xl px-5 py-4 text-sm font-bold">{pt ? "Jogar novamente" : "Play Again"} →</button>}
                <div className="mt-4 flex justify-center gap-4 text-sm font-bold"><Link href={`/daily?locale=${locale}`}>{pt ? "Modo diário" : "Daily Mode"}</Link><Link href="/">{pt ? "Início" : "Home"}</Link></div>
              </section>
            )}
          </>
        )}
      </div>
      <style jsx>{`
        .reveal-card { opacity: 0; animation: reveal 420ms ease forwards; }
        @keyframes reveal { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>
    </main>
  );
}

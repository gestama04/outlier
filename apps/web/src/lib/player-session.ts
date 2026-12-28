const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
export const PLAYER_TOKEN_STORAGE_KEY = "outlier_player_token";

export async function ensurePlayerToken(force = false): Promise<string> {
  if (force) window.localStorage.removeItem(PLAYER_TOKEN_STORAGE_KEY);
  const existingToken = force
    ? null
    : window.localStorage.getItem(PLAYER_TOKEN_STORAGE_KEY);
  const headers = new Headers();
  if (existingToken) headers.set("x-player-token", existingToken);

  const response = await fetch(
    `${API_URL}/rooms/session${force ? "?force=1" : ""}`,
    { method: "POST", headers, credentials: "include" }
  );
  if (!response.ok) throw new Error("PLAYER_SESSION_UNAVAILABLE");

  const data = await response.json() as { playerToken?: unknown };
  const token = response.headers.get("x-player-token") ??
    (typeof data.playerToken === "string" ? data.playerToken : null);
  if (!token) throw new Error("PLAYER_SESSION_UNAVAILABLE");

  window.localStorage.setItem(PLAYER_TOKEN_STORAGE_KEY, token);
  return token;
}

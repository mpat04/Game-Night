import type { SpriteId } from "@/lib/sprites";

export type LobbyInfo = {
  status: "ok";
  code: string;
  host_id: string | null;
  locked: boolean;
};

export type LobbyResult =
  | LobbyInfo
  | { status: "not_found" | "locked" | "kicked" | "bad_secret" | "not_member" | "not_host" | "cannot_kick_self" };

export type Identity = { playerId: string; secret: string };

/** What each player broadcasts about themselves through presence. */
export type PlayerPresence = {
  playerId: string;
  nickname: string;
  color: string;
  sprite: SpriteId;
  ready: boolean;
  /** When this player first joined the lobby (ms). Decides seniority. */
  joinedAt: number;
};

export type LobbyEvent =
  | { type: "refresh" }
  | { type: "kick"; target: string }
  /** Game traffic (see src/games/session.ts). */
  | { type: "game"; msg: unknown };

/** Live connection to one lobby's room. */
export interface RoomChannel {
  /** Called with everyone currently present whenever it changes. */
  onPresence(cb: (players: PlayerPresence[]) => void): void;
  onEvent(cb: (event: LobbyEvent) => void): void;
  onStatus(cb: (connected: boolean) => void): void;
  connect(): Promise<void>;
  track(me: PlayerPresence): Promise<void>;
  untrack(): Promise<void>;
  send(event: LobbyEvent): Promise<void>;
  close(): void;
}

export interface Backend {
  /** Human-readable name, shown in the footer. */
  kind: "supabase" | "local";
  createLobby(id: Identity): Promise<LobbyResult>;
  getLobby(code: string): Promise<LobbyResult>;
  joinLobby(code: string, id: Identity): Promise<LobbyResult>;
  heartbeat(code: string, id: Identity): Promise<LobbyResult>;
  setLocked(code: string, id: Identity, locked: boolean): Promise<LobbyResult>;
  kick(code: string, id: Identity, target: string): Promise<LobbyResult>;
  claimHost(code: string, id: Identity, expectedHost: string | null): Promise<LobbyResult>;
  leave(code: string, id: Identity): Promise<LobbyResult>;
  room(code: string, playerId: string): RoomChannel;
}

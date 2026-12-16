// In-browser stand-in for Supabase, used when no Supabase keys are configured.
// Lobbies live in localStorage and "realtime" runs over BroadcastChannel, so
// several tabs in one browser can play together. Handy for local development
// and tests; real multiplayer needs the Supabase backend.
import { CODE_ALPHABET, CODE_LENGTH } from "@/lib/constants";
import type { Backend, Identity, LobbyEvent, LobbyResult, PlayerPresence, RoomChannel } from "./types";

type Row = {
  code: string;
  host_id: string | null;
  locked: boolean;
  last_active_at: number;
  members: Record<string, { secret: string; kicked: boolean }>;
};

const TTL_MS = 10 * 60_000;
const KEY = "gn-local-db";

function load(): Record<string, Row> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; }
}
function save(db: Record<string, Row>) { localStorage.setItem(KEY, JSON.stringify(db)); }
function live(db: Record<string, Row>, code: string): Row | null {
  const row = db[code.toUpperCase()];
  return row && Date.now() - row.last_active_at < TTL_MS ? row : null;
}
const info = (r: Row): LobbyResult => ({ status: "ok", code: r.code, host_id: r.host_id, locked: r.locked });
function isMember(r: Row, id: Identity) {
  const m = r.members[id.playerId];
  return !!m && m.secret === id.secret && !m.kicked;
}

export function createLocalBackend(): Backend {
  const tx = async (code: string, id: Identity, fn: (r: Row) => LobbyResult | void): Promise<LobbyResult> => {
    const db = load();
    const row = live(db, code);
    if (!row) return { status: "not_found" };
    if (!isMember(row, id)) return { status: "not_member" };
    const out = fn(row);
    save(db);
    return out ?? info(row);
  };

  return {
    kind: "local",
    async createLobby(id) {
      const db = load();
      let code = "";
      do {
        code = Array.from({ length: CODE_LENGTH }, () =>
          CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
      } while (live(db, code));
      db[code] = {
        code, host_id: id.playerId, locked: false, last_active_at: Date.now(),
        members: { [id.playerId]: { secret: id.secret, kicked: false } },
      };
      save(db);
      return info(db[code]);
    },
    async getLobby(code) {
      const row = live(load(), code);
      return row ? info(row) : { status: "not_found" };
    },
    async joinLobby(code, id) {
      const db = load();
      const row = live(db, code);
      if (!row) return { status: "not_found" };
      const m = row.members[id.playerId];
      if (m) {
        if (m.secret !== id.secret) return { status: "bad_secret" };
        if (m.kicked) return { status: "kicked" };
      } else {
        if (row.locked) return { status: "locked" };
        row.members[id.playerId] = { secret: id.secret, kicked: false };
      }
      row.last_active_at = Date.now();
      save(db);
      return info(row);
    },
    heartbeat: (code, id) => tx(code, id, (r) => { r.last_active_at = Date.now(); }),
    setLocked: (code, id, locked) => tx(code, id, (r) => {
      if (r.host_id !== id.playerId) return { status: "not_host" };
      r.locked = locked;
    }),
    kick: (code, id, target) => tx(code, id, (r) => {
      if (r.host_id !== id.playerId) return { status: "not_host" };
      if (target === id.playerId) return { status: "cannot_kick_self" };
      if (r.members[target]) r.members[target].kicked = true;
    }),
    claimHost: (code, id, expected) => tx(code, id, (r) => {
      if (r.host_id === expected) r.host_id = id.playerId;
    }),
    leave: (code, id) => tx(code, id, (r) => {
      if (r.host_id === id.playerId) r.host_id = null;
    }),
    room: (code, playerId) => new LocalRoom(code, playerId),
  };
}

type Msg =
  | { kind: "state"; from: string; me: PlayerPresence }
  | { kind: "gone"; from: string }
  | { kind: "hello"; from: string }
  | { kind: "event"; from: string; event: LobbyEvent };

/** Presence over BroadcastChannel: everyone re-announces every second and is
 *  forgotten after 3 seconds of silence. */
class LocalRoom implements RoomChannel {
  private bc: BroadcastChannel;
  private peers = new Map<string, { me: PlayerPresence; seen: number }>();
  private me: PlayerPresence | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private presenceCb: (p: PlayerPresence[]) => void = () => {};
  private eventCb: (e: LobbyEvent) => void = () => {};
  private statusCb: (c: boolean) => void = () => {};
  private unload = () => this.post({ kind: "gone", from: this.playerId });

  constructor(code: string, private playerId: string) {
    this.bc = new BroadcastChannel(`gn-local:${code}`);
    this.bc.onmessage = (e: MessageEvent<Msg>) => this.handle(e.data);
  }

  private post(m: Msg) { this.bc.postMessage(m); }
  private emit() {
    const list = [...this.peers.values()].map((p) => p.me);
    if (this.me) list.push(this.me);
    this.presenceCb(list);
  }
  private handle(m: Msg) {
    if (m.from === this.playerId) return;
    if (m.kind === "state") {
      const known = this.peers.has(m.from);
      this.peers.set(m.from, { me: m.me, seen: Date.now() });
      if (!known || JSON.stringify(this.peers.get(m.from)?.me) !== JSON.stringify(m.me)) this.emit();
      else this.emit();
    } else if (m.kind === "gone") {
      if (this.peers.delete(m.from)) this.emit();
    } else if (m.kind === "hello") {
      if (this.me) this.post({ kind: "state", from: this.playerId, me: this.me });
    } else if (m.kind === "event") {
      this.eventCb(m.event);
    }
  }

  onPresence(cb: (p: PlayerPresence[]) => void) { this.presenceCb = cb; }
  onEvent(cb: (e: LobbyEvent) => void) { this.eventCb = cb; }
  onStatus(cb: (c: boolean) => void) { this.statusCb = cb; }

  async connect() {
    this.timer = setInterval(() => {
      if (this.me) this.post({ kind: "state", from: this.playerId, me: this.me });
      const now = Date.now();
      let changed = false;
      for (const [id, p] of this.peers) if (now - p.seen > 3000) { this.peers.delete(id); changed = true; }
      if (changed) this.emit();
    }, 1000);
    window.addEventListener("pagehide", this.unload);
    this.post({ kind: "hello", from: this.playerId });
    this.statusCb(true);
    // Give other tabs a moment to answer before reporting who's here.
    await new Promise((r) => setTimeout(r, 300));
    this.emit();
  }
  async track(me: PlayerPresence) {
    this.me = me;
    this.post({ kind: "state", from: this.playerId, me });
    this.emit();
  }
  async untrack() {
    this.me = null;
    this.post({ kind: "gone", from: this.playerId });
    this.emit();
  }
  async send(event: LobbyEvent) { this.post({ kind: "event", from: this.playerId, event }); }
  close() {
    if (this.timer) clearInterval(this.timer);
    window.removeEventListener("pagehide", this.unload);
    if (this.me) this.post({ kind: "gone", from: this.playerId });
    this.bc.close();
  }
}

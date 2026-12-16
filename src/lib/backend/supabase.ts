import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import type { Backend, Identity, LobbyEvent, LobbyResult, PlayerPresence, RoomChannel } from "./types";

export function createSupabaseBackend(url: string, key: string): Backend {
  const sb: SupabaseClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { params: { eventsPerSecond: 20 } },
  });

  async function rpc(fn: string, args: Record<string, unknown>): Promise<LobbyResult> {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as LobbyResult;
  }
  const who = (id: Identity) => ({ p_player_id: id.playerId, p_secret: id.secret });

  return {
    kind: "supabase",
    createLobby: (id) => rpc("gn_create_lobby", who(id)),
    getLobby: (code) => rpc("gn_get_lobby", { p_code: code }),
    joinLobby: (code, id) => rpc("gn_join_lobby", { p_code: code, ...who(id) }),
    heartbeat: (code, id) => rpc("gn_heartbeat", { p_code: code, ...who(id) }),
    setLocked: (code, id, locked) => rpc("gn_set_locked", { p_code: code, ...who(id), p_locked: locked }),
    kick: (code, id, target) => rpc("gn_kick", { p_code: code, ...who(id), p_target: target }),
    claimHost: (code, id, expectedHost) =>
      rpc("gn_claim_host", { p_code: code, ...who(id), p_expected_host: expectedHost }),
    leave: (code, id) => rpc("gn_leave", { p_code: code, ...who(id) }),
    room: (code, playerId) => new SupabaseRoom(sb, code, playerId),
  };
}

class SupabaseRoom implements RoomChannel {
  private channel: RealtimeChannel;
  private presenceCb: (players: PlayerPresence[]) => void = () => {};
  private eventCb: (e: LobbyEvent) => void = () => {};
  private statusCb: (connected: boolean) => void = () => {};

  constructor(private sb: SupabaseClient, code: string, playerId: string) {
    this.channel = sb.channel(`game-night:lobby:${code}`, {
      config: { presence: { key: playerId }, broadcast: { self: false } },
    });
    this.channel.on("presence", { event: "sync" }, () => {
      const state = this.channel.presenceState<PlayerPresence>();
      const players: PlayerPresence[] = [];
      for (const metas of Object.values(state)) {
        // One player may have several tabs open; use the latest state.
        const meta = metas[metas.length - 1];
        if (meta?.playerId) players.push(meta);
      }
      this.presenceCb(players);
    });
    this.channel.on("broadcast", { event: "lobby" }, ({ payload }) => this.eventCb(payload as LobbyEvent));
  }

  onPresence(cb: (players: PlayerPresence[]) => void) { this.presenceCb = cb; }
  onEvent(cb: (e: LobbyEvent) => void) { this.eventCb = cb; }
  onStatus(cb: (connected: boolean) => void) { this.statusCb = cb; }

  connect() {
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      this.channel.subscribe((status) => {
        const ok = status === "SUBSCRIBED";
        this.statusCb(ok);
        if (settled) return;
        if (ok) { settled = true; resolve(); }
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          settled = true;
          reject(new Error(`Realtime ${status.toLowerCase()}`));
        }
      });
    });
  }
  async track(me: PlayerPresence) { await this.channel.track(me); }
  async untrack() { await this.channel.untrack(); }
  async send(event: LobbyEvent) {
    await this.channel.send({ type: "broadcast", event: "lobby", payload: event });
  }
  close() { void this.sb.removeChannel(this.channel); }
}

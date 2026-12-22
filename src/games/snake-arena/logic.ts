import { makeRng } from "../rng";
import { SPRITE_IDS } from "@/lib/sprites";
import type { InitContext, Outcome, Seat, Seats, Settings } from "../types";

// ---------------------------------------------------------------------------
// The round record (stored moves). The live game runs in the simulation below;
// the only stored move is the referee's single "end" move with the result.
// ---------------------------------------------------------------------------

export type EndWhy = "last" | "crash" | "time" | "bots";
export type EndMove = {
  type: "end";
  /** A playerId, a bot id ("bot:0"…) or null for a tie. */
  winner: string | null;
  /** playerIds and bot ids, best first. */
  ranking: string[];
  /** Final length per snake (seats in seat order, then bots). */
  lengths: number[];
  why: EndWhy;
};
export type Move = EndMove;

export type State = {
  players: string[];
  /** Computer-controlled snakes that join the round (simulated on every device). */
  bots: number;
  end: (EndMove & { reason: string }) | null;
};

export const MAX_SNAKES = 8;
export const BOT_NAMES = ["Bot Pip", "Bot Mo", "Bot Tess"];
export const botId = (k: number) => `bot:${k}`;
export const isBotId = (id: string | null): id is string => !!id && id.startsWith("bot:");
export const botName = (id: string) => BOT_NAMES[Number(id.slice(4))] ?? "Bot";

/** Bot seats for `GameDefinition.extraSeats`, so a bot's round win counts in a best-of match. */
export function botSeatsOf(state: State, seats: Seat[]): Seat[] {
  const used = new Set(seats.map((s) => s.color));
  const free = BOT_COLOR_ORDER.filter((c) => !used.has(c));
  return Array.from({ length: state.bots }, (_, k) => ({ playerId: botId(k), nickname: BOT_NAMES[k], color: free[k] ?? "cocoa", sprite: SPRITE_IDS[k % SPRITE_IDS.length] }));
}

/** Bots take colors no seated player is using, in this order. */
export const BOT_COLOR_ORDER = ["tangerine", "lime", "periwinkle", "cocoa", "sunflower", "teal", "lavender", "bubblegum", "coral", "sky", "mint", "orchid"];

/** How many bots join: the host's pick, capped so there are never more than 8 snakes. */
export function botsOf(settings: Settings, seats: number) {
  const b = Number(settings.bots);
  return Number.isInteger(b) ? Math.max(0, Math.min(b, BOT_NAMES.length, MAX_SNAKES - seats)) : 0;
}

/** Every snake's id in sim order: seats first, then bots. */
export function snakeIds(players: string[], bots: number) {
  return [...players, ...Array.from({ length: bots }, (_, k) => botId(k))];
}

export function init(ctx: InitContext<Seats>): State {
  return { players: [...ctx.players], bots: botsOf(ctx.settings, ctx.players.length), end: null };
}

export function apply(state: State, move: Move, by: string): State | null {
  if (state.end || !state.players.includes(by) || !move || typeof move !== "object" || move.type !== "end") return null;
  const { winner, ranking, lengths, why } = move;
  const ids = snakeIds(state.players, state.bots);
  const n = ids.length;
  if (winner !== null && !ids.includes(winner)) return null;
  if (!Array.isArray(ranking) || ranking.length !== n || new Set(ranking).size !== n || !ranking.every((p) => ids.includes(p))) return null;
  if (!Array.isArray(lengths) || lengths.length !== n || !lengths.every((l) => Number.isInteger(l) && l >= 0 && l < 100000)) return null;
  if (why !== "last" && why !== "crash" && why !== "time" && why !== "bots") return null;
  if (why === "bots" && !state.bots) return null;
  const best = winner === null ? 0 : lengths[ids.indexOf(winner)];
  const solo = state.players.length === 1;
  let reason: string;
  if (solo && !state.bots) reason = why === "time" ? "Time's up, and you were still slithering!" : "Then you crashed.";
  else if (why === "bots") reason = winner ? `Every player crashed. Longest bot left: ${best}` : "Every player crashed, and the bots tied for longest";
  else if (why === "last") reason = `Last snake slithering, ${best} long`;
  else if (why === "crash") reason = winner ? `Longest of the last ones standing (${best})` : "The last snakes crashed out together";
  else reason = winner ? `Time's up! Longest snake: ${best}` : "Time's up with a tie for longest";
  return {
    players: state.players,
    bots: state.bots,
    end: { type: "end", winner, ranking: [...ranking], lengths: [...lengths], why, reason },
  };
}

export function outcome(state: State): Outcome | null {
  const e = state.end;
  if (!e) return null;
  const solo = state.players.length === 1;
  if (solo && !state.bots) {
    // Solo: grow as long as you can.
    return { winner: e.why === "time" ? state.players[0] : null, headline: `Length ${e.lengths[0]}!`, reason: e.reason };
  }
  if (isBotId(e.winner)) return { winner: e.winner, headline: `${botName(e.winner)} wins!`, reason: e.reason };
  // Every player crashed and the bots tied: that's still a loss for the people, not a draw.
  if (e.why === "bots" && !e.winner) return { winner: null, headline: "The bots win!", reason: e.reason };
  if (solo && e.winner === state.players[0]) return { winner: e.winner, headline: "You outlasted the bots!", reason: e.reason };
  return { winner: e.winner, reason: e.reason };
}

// ---------------------------------------------------------------------------
// Deterministic simulation. Pure: step(sim, cfg, turns) → new sim.
// ---------------------------------------------------------------------------

/** 0 up, 1 right, 2 down, 3 left. */
export type Dir = 0 | 1 | 2 | 3;
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;

export type Snake = {
  /** Cell indices (y * cols + x), head first. */
  body: number[];
  /** Direction of the last move (or the way it faces before the start). */
  dir: Dir;
  alive: boolean;
  /** Segments still to grow. */
  grow: number;
  /** Tick it died on, -1 while alive. */
  died: number;
  /** Highest input sequence number applied for this player. */
  ack: number;
};

export type Sim = { tick: number; snakes: Snake[]; food: number[]; rng: number };
export type Turn = { seq: number; dir: Dir };

export type Cfg = {
  cols: number;
  rows: number;
  wrap: boolean;
  tps: number;
  foodTarget: number;
  /** Snakes start moving on the step after this tick (3-2-1 countdown). */
  startTick: number;
  /** Round ends when tick reaches this (0 = no limit). */
  endTick: number;
  /** All snakes: seated players first, then bots. */
  n: number;
  /** How many of the snakes are bots (the last ones). */
  bots: number;
};

export const SPEEDS: Record<string, number> = { slow: 6, normal: 8, fast: 11 };
export const ARENAS: Record<string, [number, number]> = { small: [24, 18], medium: [32, 22], large: [40, 28] };
export const SNAPSHOT_EVERY = 3;
const START_LEN = 3;

export function configOf(settings: Settings, seats: number): Cfg {
  const bots = botsOf(settings, seats);
  const n = seats + bots;
  const tps = SPEEDS[String(settings.speed)] ?? SPEEDS.normal;
  const [cols, rows] = ARENAS[String(settings.arena)] ?? ARENAS.medium;
  const lots = settings.food === "lots";
  const limit = Number(settings.timeLimit);
  const secs = Number.isFinite(limit) && limit > 0 ? limit : 0;
  const startTick = 3 * tps;
  return {
    cols, rows,
    wrap: settings.walls === "wrap",
    tps,
    foodTarget: lots ? 3 + n * 2 : 1 + Math.ceil(n / 2),
    startTick,
    endTick: secs ? startTick + secs * tps : 0,
    n,
    bots,
  };
}

/** mulberry32 with the state carried in the sim, so every device spawns the same food. */
export function rnd(s: number): [number, number] {
  const a = (s + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, a];
}

export function neighbor(cfg: Cfg, cell: number, d: Dir): number {
  let x = (cell % cfg.cols) + DX[d];
  let y = Math.floor(cell / cfg.cols) + DY[d];
  if (cfg.wrap) {
    x = (x + cfg.cols) % cfg.cols;
    y = (y + cfg.rows) % cfg.rows;
  } else if (x < 0 || y < 0 || x >= cfg.cols || y >= cfg.rows) return -1;
  return y * cfg.cols + x;
}

/** Spawn spots spread around the edges, facing inward. */
export function spawns(cfg: Cfg, seed: number): Snake[] {
  const { cols, rows, n } = cfg;
  // Edges in fill order: left, right, top, bottom, then around again.
  const order = ["left", "right", "top", "bottom"] as const;
  const per: Record<(typeof order)[number], number> = { left: 0, right: 0, top: 0, bottom: 0 };
  const edgeOf = Array.from({ length: n }, (_, i) => order[i % 4]);
  const slots: { edge: (typeof order)[number]; j: number }[] = edgeOf.map((edge) => ({ edge, j: per[edge]++ }));
  const out: Snake[] = slots.map(({ edge, j }) => {
    const m = per[edge];
    const along = (len: number) => Math.max(4, Math.min(len - 5, Math.round((len * (j + 1)) / (m + 1)) - 2));
    let head: [number, number], dir: Dir;
    if (edge === "left") { head = [START_LEN, along(rows)]; dir = 1; }
    else if (edge === "right") { head = [cols - 1 - START_LEN, rows - 1 - along(rows)]; dir = 3; }
    else if (edge === "top") { head = [along(cols), START_LEN]; dir = 2; }
    else { head = [cols - 1 - along(cols), rows - 1 - START_LEN]; dir = 0; }
    const body: number[] = [];
    for (let k = 0; k < START_LEN; k++) {
      body.push((head[1] - DY[dir] * k) * cols + (head[0] - DX[dir] * k));
    }
    return { body, dir, alive: true, grow: 0, died: -1, ack: 0 };
  });
  // Shuffle which seat gets which spot.
  return makeRng(seed ^ 0x5a5a).shuffle(out);
}

export function initSim(cfg: Cfg, seed: number): Sim {
  const sim: Sim = { tick: 0, snakes: spawns(cfg, seed), food: [], rng: (seed * 2654435761) >>> 0 };
  return refill(sim, cfg);
}

function refill(sim: Sim, cfg: Cfg): Sim {
  if (sim.food.length >= cfg.foodTarget) return sim;
  const total = cfg.cols * cfg.rows;
  const taken = new Uint8Array(total);
  for (const s of sim.snakes) if (s.alive) for (const c of s.body) taken[c] = 1;
  for (const f of sim.food) taken[f] = 1;
  // Keep the cell straight in front of each head free, so food never pops into a mouth.
  for (const s of sim.snakes) if (s.alive) { const c = neighbor(cfg, s.body[0], s.dir); if (c >= 0) taken[c] = 1; }
  const food = [...sim.food];
  let rng = sim.rng;
  while (food.length < cfg.foodTarget) {
    let pick = -1;
    for (let tries = 0; tries < 40 && pick < 0; tries++) {
      const [r, s] = rnd(rng);
      rng = s;
      const c = Math.floor(r * total);
      if (!taken[c]) pick = c;
    }
    if (pick < 0) {
      const free: number[] = [];
      for (let c = 0; c < total; c++) if (!taken[c]) free.push(c);
      if (!free.length) break;
      const [r, s] = rnd(rng);
      rng = s;
      pick = free[Math.floor(r * free.length)];
    }
    taken[pick] = 1;
    food.push(pick);
  }
  return { ...sim, food, rng };
}

/** Advance one tick. `turns[i]` is the next unapplied input of seat i, if any. */
export function step(sim: Sim, cfg: Cfg, turns: readonly (Turn | null | undefined)[]): Sim {
  const tick = sim.tick + 1;
  const snakes = sim.snakes.map((s) => ({ ...s }));
  snakes.forEach((s, i) => {
    const t = turns[i];
    if (!t || t.seq <= s.ack) return;
    s.ack = t.seq;
    // Turning back into your own neck is ignored.
    if (s.alive && neighbor(cfg, s.body[0], t.dir) !== s.body[1]) s.dir = t.dir;
  });
  if (cfg.bots && tick > cfg.startTick) steerBots(sim, cfg, snakes, tick);
  let food = sim.food;
  if (tick > cfg.startTick) {
    food = [...food];
    const heads = snakes.map((s) => (s.alive ? neighbor(cfg, s.body[0], s.dir) : -1));
    const moved: (number[] | null)[] = snakes.map((s, i) => {
      if (!s.alive || heads[i] < 0) return null;
      const fi = food.indexOf(heads[i]);
      if (fi >= 0) { food.splice(fi, 1); s.grow++; }
      const body = [heads[i], ...s.body];
      if (s.grow > 0) s.grow--;
      else body.pop();
      return body;
    });
    const occ = new Map<number, number>();
    for (const b of moved) if (b) for (const c of b) occ.set(c, (occ.get(c) ?? 0) + 1);
    snakes.forEach((s, i) => {
      if (!s.alive) return;
      const b = moved[i];
      if (!b || (occ.get(b[0]) ?? 0) > 1) {
        // Leave the body where it was, so it fades out just before the crash.
        s.alive = false;
        s.died = tick;
      } else s.body = b;
    });
  }
  return refill({ tick, snakes, food, rng: sim.rng }, cfg);
}

// ---------------------------------------------------------------------------
// Bots. Steered inside step() from the sim alone, so every device agrees.
// ---------------------------------------------------------------------------

const FLOOD_LIMIT = 16;
/** Bots only notice berries this close (in steps), so they wander a bit. */
const SIGHT = 12;

/** A repeatable 0..1 number for this bot on this tick (doesn't touch sim.rng). */
function botNoise(sim: Sim, tick: number, i: number, salt: number) {
  return rnd((sim.rng ^ Math.imul(tick, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b) ^ salt) >>> 0)[0];
}

function steerBots(sim: Sim, cfg: Cfg, snakes: Snake[], tick: number) {
  const total = cfg.cols * cfg.rows;
  // Cells that will still be filled after everyone moves (tails that move on are free).
  const blocked = new Uint8Array(total);
  for (const s of snakes) {
    if (!s.alive) continue;
    const keep = s.grow > 0 ? s.body.length : s.body.length - 1;
    for (let k = 0; k < keep; k++) blocked[s.body[k]] = 1;
  }
  const humans = cfg.n - cfg.bots;
  for (let i = humans; i < cfg.n; i++) {
    const me = snakes[i];
    if (!me.alive) continue;
    // Cells another head could step into next: risky (both crash).
    const danger = new Uint8Array(total);
    snakes.forEach((o, j) => {
      if (j === i || !o.alive) return;
      for (let d = 0; d < 4; d++) {
        const c = neighbor(cfg, o.body[0], d as Dir);
        if (c >= 0) danger[c] = 1;
      }
    });
    // Now and then a bot gets distracted and stops chasing berries: keeps them beatable.
    const lazy = botNoise(sim, tick, i, 0x1234) < 0.2;
    let best = me.dir, bestScore = -Infinity;
    for (let d = 0; d < 4; d++) {
      if (d === (me.dir + 2) % 4) continue;
      const c = neighbor(cfg, me.body[0], d as Dir);
      let score: number;
      if (c < 0 || blocked[c]) score = -1e6;
      else {
        const space = flood(cfg, blocked, c, FLOOD_LIMIT);
        const need = Math.min(FLOOD_LIMIT, me.body.length + 2);
        score = space >= need ? 0 : -2000 + space * 50;
        if (danger[c]) score -= 600;
        if (!lazy) score -= Math.min(SIGHT, foodDist(cfg, c, sim.food)) * 4;
        if (d === me.dir) score += 1;
      }
      score += botNoise(sim, tick, i, d) * 3;
      if (score > bestScore) { bestScore = score; best = d as Dir; }
    }
    me.dir = best;
  }
}

function flood(cfg: Cfg, blocked: Uint8Array, start: number, limit: number) {
  const seen = new Set<number>([start]);
  const queue = [start];
  for (let q = 0; q < queue.length && seen.size < limit; q++) {
    for (let d = 0; d < 4; d++) {
      const c = neighbor(cfg, queue[q], d as Dir);
      if (c < 0 || blocked[c] || seen.has(c)) continue;
      seen.add(c);
      queue.push(c);
    }
  }
  return seen.size;
}

function foodDist(cfg: Cfg, cell: number, food: number[]) {
  if (!food.length) return 0;
  const x = cell % cfg.cols, y = Math.floor(cell / cfg.cols);
  let best = Infinity;
  for (const f of food) {
    let dx = Math.abs((f % cfg.cols) - x), dy = Math.abs(Math.floor(f / cfg.cols) - y);
    if (cfg.wrap) { dx = Math.min(dx, cfg.cols - dx); dy = Math.min(dy, cfg.rows - dy); }
    best = Math.min(best, dx + dy);
  }
  return best;
}

export function aliveCount(sim: Sim) {
  return sim.snakes.filter((s) => s.alive).length;
}

export function finished(sim: Sim, cfg: Cfg) {
  if (sim.tick <= cfg.startTick) return false;
  const humans = cfg.n - cfg.bots;
  // With bots, there's no point watching them once every player is out.
  if (cfg.bots && !sim.snakes.slice(0, humans).some((s) => s.alive)) return true;
  return aliveCount(sim) <= (cfg.n >= 2 ? 1 : 0) || (cfg.endTick > 0 && sim.tick >= cfg.endTick);
}

/** The referee's end move for a finished sim. `players` = every snake's id (see snakeIds). */
export function result(sim: Sim, players: string[], bots = 0): EndMove {
  const lengths = sim.snakes.map((s) => s.body.length);
  const idx = players.map((_, i) => i);
  const key = (i: number) => {
    const s = sim.snakes[i];
    return [s.alive ? 1 : 0, s.alive ? 0 : s.died, s.body.length];
  };
  idx.sort((a, b) => {
    const ka = key(a), kb = key(b);
    for (let k = 0; k < 3; k++) if (ka[k] !== kb[k]) return kb[k] - ka[k];
    return a - b;
  });
  const alive = idx.filter((i) => sim.snakes[i].alive);
  let pool: number[];
  let why: EndWhy;
  const humans = players.length - bots;
  if (alive.length === 1 && players.length >= 2) { pool = alive; why = "last"; }
  else if (alive.length > 0 && bots && alive.every((i) => i >= humans)) { pool = alive; why = "bots"; }
  else if (alive.length === 0) {
    const last = Math.max(...sim.snakes.map((s) => s.died));
    pool = idx.filter((i) => sim.snakes[i].died === last);
    why = "crash";
  } else { pool = alive; why = "time"; }
  const best = Math.max(...pool.map((i) => lengths[i]));
  const top = pool.filter((i) => lengths[i] === best);
  return { type: "end", winner: top.length === 1 ? players[top[0]] : null, ranking: idx.map((i) => players[i]), lengths, why };
}

// ---------------------------------------------------------------------------
// Compact snapshot encoding for the network.
// ---------------------------------------------------------------------------

/** [body, dir, alive, grow, died, ack]; body = head index then one letter per segment. */
export type SnakeWire = [string, number, number, number, number, number];
export type Snap = { k: "s"; t: number; s: SnakeWire[]; f: number[]; r: number };

const LETTERS = "urdl";

function encodeBody(cfg: Cfg, body: number[]) {
  let out = String(body[0]);
  for (let i = 1; i < body.length; i++) {
    let d = 0;
    for (; d < 4; d++) if (neighbor({ ...cfg, wrap: true }, body[i - 1], d as Dir) === body[i]) break;
    out += LETTERS[d & 3];
  }
  return out;
}

function decodeBody(cfg: Cfg, str: string): number[] | null {
  const m = /^(\d+)([urdl]*)$/.exec(str);
  if (!m) return null;
  const total = cfg.cols * cfg.rows;
  let c = Number(m[1]);
  if (c >= total) return null;
  const body = [c];
  const wrapCfg = { ...cfg, wrap: true };
  for (const ch of m[2]) {
    c = neighbor(wrapCfg, c, LETTERS.indexOf(ch) as Dir);
    body.push(c);
  }
  return body;
}

export function encodeSim(cfg: Cfg, sim: Sim): Snap {
  return {
    k: "s",
    t: sim.tick,
    s: sim.snakes.map((s) => [encodeBody(cfg, s.body), s.dir, s.alive ? 1 : 0, s.grow, s.died, s.ack]),
    f: [...sim.food],
    r: sim.rng,
  };
}

const isInt = (v: unknown, lo = 0): v is number => Number.isInteger(v) && (v as number) >= lo;

export function decodeSim(cfg: Cfg, data: unknown): Sim | null {
  const d = data as Snap;
  if (!d || d.k !== "s" || !isInt(d.t) || !Array.isArray(d.s) || d.s.length !== cfg.n || !Array.isArray(d.f) || !isInt(d.r)) return null;
  const total = cfg.cols * cfg.rows;
  if (!d.f.every((c) => isInt(c) && c < total)) return null;
  const snakes: Snake[] = [];
  for (const w of d.s) {
    if (!Array.isArray(w) || w.length !== 6 || typeof w[0] !== "string") return null;
    const body = decodeBody(cfg, w[0]);
    const [, dir, alive, grow, died, ack] = w;
    if (!body || !isInt(dir) || dir > 3 || (alive !== 0 && alive !== 1) || !isInt(grow) || !isInt(died, -1) || !isInt(ack)) return null;
    snakes.push({ body, dir: dir as Dir, alive: alive === 1, grow, died, ack });
  }
  return { tick: d.t, snakes, food: [...d.f], rng: d.r };
}

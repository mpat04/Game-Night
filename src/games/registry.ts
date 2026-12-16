import type { GameDefinition } from "./types";
import { fleetHunt } from "./fleet-hunt";
import { mirrorMaze } from "./mirror-maze";
import { stackDuel } from "./stack-duel";
import { snakeArena } from "./snake-arena";
import { ticTacTwist } from "./tic-tac-twist";

// Each game keeps its own state and move types; the match layer treats them opaquely.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGame = GameDefinition<any, any, any>;

export const GAMES: AnyGame[] = [ticTacTwist, fleetHunt, mirrorMaze, stackDuel, snakeArena];

export function getGame(id: string): AnyGame | undefined {
  return GAMES.find((g) => g.id === id);
}

export function defaultSettings(game: AnyGame) {
  return Object.fromEntries(game.settings.map((s) => [s.key, s.default]));
}

export function playerRange(game: AnyGame) {
  return game.players ?? { min: 2, max: 2 };
}

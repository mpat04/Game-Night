import type { GameDefinition } from "./types";
import { bombPass } from "./bomb-pass";
import { fleetHunt } from "./fleet-hunt";
import { imposter } from "./imposter";
import { cambio } from "./cambio";
import { crazyEights } from "./crazy-eights";
import { deepDive } from "./deep-dive";
import { mirrorMaze } from "./mirror-maze";
import { stackDuel } from "./stack-duel";
import { snakeArena } from "./snake-arena";
import { spoons } from "./spoons";
import { stallStreet } from "./stall-street";
import { ticTacTwist } from "./tic-tac-twist";
import { triviaShowdown } from "./trivia-showdown";
import { wordGridRush } from "./word-grid-rush";

// Each game keeps its own state and move types; the match layer treats them opaquely.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGame = GameDefinition<any, any, any>;

export const GAMES: AnyGame[] = [ticTacTwist, fleetHunt, mirrorMaze, stackDuel, cambio, crazyEights, spoons, stallStreet, wordGridRush, bombPass, snakeArena, imposter, triviaShowdown, deepDive];

export function getGame(id: string): AnyGame | undefined {
  return GAMES.find((g) => g.id === id);
}

export function defaultSettings(game: AnyGame) {
  return Object.fromEntries(game.settings.map((s) => [s.key, s.default]));
}

export function playerRange(game: AnyGame) {
  return game.players ?? { min: 2, max: 2 };
}

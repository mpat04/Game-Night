import { botSeats } from "../shared/cards/seats";
import type { GameDefinition } from "../types";
import { Thumbnail } from "./art";
import { Board } from "./Board";
import { apply, init, outcome, turnOf, type Move, type State } from "./logic";

export const fleetHunt: GameDefinition<State, Move> = {
  id: "fleet-hunt",
  name: "Fleet Hunt",
  tagline: "Hide your boats, hunt theirs, one shot at a time.",
  howTo: [
    "Secretly place your fleet, then press Ready.",
    "Take turns firing at a cell of their waters: hit or splash?",
    "Sonar pings tell you how many ship cells hide in the 3×3 around a cell.",
    "Sink every ship to win.",
    "Playing alone? You hunt the computer's fleet.",
  ],
  accent: "#22B8CF",
  minutes: "8–15 min",
  players: { min: 1, max: 2 },
  settings: [
    {
      key: "grid",
      label: "Grid & fleet",
      options: [{ value: 8, label: "8×8 · 4 ships" }, { value: 10, label: "10×10 · 5 ships" }],
      default: 10,
    },
    {
      key: "sonar",
      label: "Sonar pings",
      help: "Per player. A ping uses your turn.",
      options: [{ value: 0, label: "None" }, { value: 1, label: "1" }, { value: 2, label: "2" }, { value: 3, label: "3" }],
      default: 1,
    },
    {
      key: "again",
      label: "Hit = shoot again",
      options: [{ value: false, label: "Off" }, { value: true, label: "On" }],
      default: false,
    },
    {
      key: "timer",
      label: "Turn timer",
      help: "When it runs out, the turn is skipped.",
      options: [{ value: 0, label: "Off" }, { value: 20, label: "20s" }, { value: 45, label: "45s" }],
      default: 0,
    },
  ],
  init,
  apply,
  outcome,
  turnOf,
  extraSeats: botSeats,
  Board,
  Thumbnail,
};

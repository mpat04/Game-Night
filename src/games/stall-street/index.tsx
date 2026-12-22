import type { GameDefinition, Seat } from "../types";
import { botSeats, CARD_DROP_NOTE, seatOut } from "../shared/cards/seats";
import { Thumbnail } from "./art";
import { Board } from "./Board";
import { apply, init, MAX_SEATS, outcome, turnOf, type Move, type State } from "./logic";

export const stallStreet: GameDefinition<State, Move, Seat[]> = {
  id: "stall-street",
  name: "Stall Street",
  tagline: "Build a night market, light your lanes, and send a Magpie after everyone else's.",
  howTo: [
    "On your turn, take 2 cards from the deck or the window, then do up to 3 things.",
    "Open a stall, play a trick, sell any card for coins, or spend coins on a card in the window.",
    "Fill a lane with stalls of one trade and it lights up: short lanes are worth 1 lantern, long ones up to 3.",
    "Rush Hour and the Food Critic make rivals pay your visitor fees. Short on coins? They pay in stalls.",
    "Someone after your street? A Night Owl from your hand stops them.",
    "Every round is a new night with its own twist. First to enough lanterns wins.",
  ],
  accent: "#A58BE0",
  minutes: "10–20 min",
  players: { min: 1, max: MAX_SEATS },
  settings: [
    {
      key: "bots",
      label: "Computer players",
      help: "Bots fill extra seats. Playing alone? One joins automatically.",
      options: [0, 1, 2, 3, 4, 5].map((v) => ({ value: v, label: v ? String(v) : "None" })),
      default: 0,
    },
    {
      key: "goal",
      label: "Lanterns to win",
      options: [{ value: 4, label: "4 (quick)" }, { value: 6, label: "6" }, { value: 8, label: "8 (long)" }],
      default: 6,
    },
    {
      key: "nights",
      label: "Night twists",
      help: "Each round brings something new: fog, a full moon, a festival…",
      options: [{ value: true, label: "On" }, { value: false, label: "Off" }],
      default: true,
    },
    {
      key: "reply",
      label: "Time to answer",
      help: "How long you have to pay up or send a Night Owl. After that you pay automatically.",
      options: [{ value: 15, label: "15 s" }, { value: 30, label: "30 s" }, { value: 0, label: "No limit" }],
      default: 30,
    },
  ],
  init,
  apply,
  outcome,
  extraSeats: botSeats,
  dropNote: CARD_DROP_NOTE,
  isOut: seatOut,
  turnOf,
  Board,
  Thumbnail,
};

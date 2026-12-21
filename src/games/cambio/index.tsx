import type { GameDefinition, Seat } from "../types";
import { Thumbnail } from "./art";
import { Board } from "./Board";
import { botSeats, CARD_DROP_NOTE, seatOut } from "../shared/cards/seats";
import { apply, init, outcome, turnOf, type Move, type State } from "./logic";

export const cambio: GameDefinition<State, Move, Seat[]> = {
  id: "cambio",
  name: "Cambio",
  tagline: "Four cards face-down. Remember them, swap them, get the lowest hand.",
  howTo: [
    "You get 4 face-down cards. Peek at your near two once, then remember them.",
    "On your turn draw a card: swap it for one of yours, or discard it.",
    "Discarded 7–8 peek at yours, 9–10 spy on theirs, J/Q/K swap cards around.",
    "Any time a card hits the discards, stick a card of the same rank onto it. Wrong guess = a penalty card.",
    "Think you're lowest? Call Cambio at the start of your turn. Everyone else gets one last turn.",
    "Lowest total wins. Ace 1, 2–10 face value, J/Q/K 10, red King and Joker low.",
  ],
  accent: "#F25F7A",
  minutes: "10–15 min",
  players: { min: 1, max: 8 },
  settings: [
    {
      key: "bots",
      label: "Computer players",
      help: "Bots fill extra seats. Playing alone? One joins automatically.",
      options: [{ value: 0, label: "None" }, { value: 1, label: "1" }, { value: 2, label: "2" }, { value: 3, label: "3" }, { value: 4, label: "4" }],
      default: 0,
    },
    {
      key: "powers",
      label: "Face-card powers",
      options: [
        { value: "classic", label: "J & Q blind swap · black K look & swap" },
        { value: "queen", label: "J blind swap · Q look & swap · K none" },
      ],
      default: "classic",
    },
    {
      key: "powerOn",
      label: "Powers work",
      options: [
        { value: "drawn", label: "Only when you discard the card you drew" },
        { value: "any", label: "On any card you discard on your turn" },
      ],
      default: "drawn",
    },
    {
      key: "redKing",
      label: "Red King is worth",
      options: [{ value: -1, label: "−1" }, { value: 0, label: "0" }],
      default: -1,
    },
    {
      key: "jokers",
      label: "Jokers (worth 0)",
      options: [{ value: true, label: "In the deck" }, { value: false, label: "Out" }],
      default: true,
    },
    {
      key: "stickOthers",
      label: "Stick other players' cards",
      help: "If it matches, you give them one of your cards.",
      options: [{ value: false, label: "Off" }, { value: true, label: "On" }],
      default: false,
    },
    {
      key: "takeDiscard",
      label: "Draw from the discard pile",
      help: "The taken card must be swapped into your hand.",
      options: [{ value: false, label: "Off" }, { value: true, label: "On" }],
      default: false,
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

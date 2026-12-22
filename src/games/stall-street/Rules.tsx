"use client";

import { CartIcon, Coin, Lantern, TradeIcon, TrickIcon } from "./art";
import { TRADE_IDS, TRADES, TRICKS, type Trick } from "./cards";
import { HAND_LIMIT, type State } from "./logic";

/** The rules and every card, a tap away during the game. */
export function Rules({ state, onClose }: { state: State; onClose: () => void }) {
  return (
    <div className="result-backdrop fixed inset-0 z-30 grid place-items-center bg-ink/40 p-3" role="dialog" aria-modal="true" aria-label="How to play" onClick={onClose}>
      <div className="card pop-in flex max-h-[88dvh] w-full max-w-lg flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-col gap-4 overflow-y-auto p-4">
          <section>
            <h2 className="font-display text-2xl font-bold">How to play</h2>
            <p className="font-semibold">Light up your market street. First to {state.rules.goal} lanterns wins.</p>
          </section>
          <section>
            <h3 className="font-display text-lg font-semibold">On your turn</h3>
            <ol className="list-decimal space-y-1 pl-5 text-sm font-semibold">
              <li>Take 2 cards from the deck or the window (4 if your hand is empty).</li>
              <li>Do up to 3 things: open a stall, play a trick, sell a card for its coins, or buy a card in the window for its coins plus 2.</li>
              <li>End your turn with {HAND_LIMIT} cards or fewer.</li>
            </ol>
            <p className="mt-1 text-sm font-semibold text-ink-soft">The very first turn of the game is shorter, because going first is an advantage. Everyone after that starts with a coin more than the player before.</p>
          </section>
          <section>
            <h3 className="font-display text-lg font-semibold">Lanes</h3>
            <p className="mb-2 text-sm font-semibold">Stalls of one trade share a lane. Fill it and it lights up, and its stalls can&apos;t be stolen or swapped. The fee is what a visitor pays with 1, 2, … stalls open.</p>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {TRADE_IDS.map((t) => (
                <li key={t} className="flex items-center gap-1.5 rounded-lg border-2 border-ink px-1.5 py-1 text-sm font-bold" style={{ background: `color-mix(in srgb, ${TRADES[t].hex} 25%, var(--color-paper))` }}>
                  <TradeIcon trade={t} size={24} />{TRADES[t].name}
                  <span className="ml-auto flex items-center gap-0.5"><Coin size={13} />{TRADES[t].fees.join(" · ")}</span>
                  <span className="flex" aria-label={`${TRADES[t].lanterns} lanterns`}>{Array.from({ length: TRADES[t].lanterns }, (_, i) => <Lantern key={i} size={12} />)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 flex items-center gap-2 text-sm font-semibold"><CartIcon size={30} /><span>Carts fit more than one trade. On your turn, tap a cart on your street to move it for free.</span></p>
          </section>
          <section>
            <h3 className="mb-1 font-display text-lg font-semibold">Tricks</h3>
            <ul className="flex flex-col gap-1.5">
              {(Object.keys(TRICKS) as Trick[]).map((k) => (
                <li key={k} className="flex items-center gap-2 rounded-lg border-2 border-ink p-1.5 text-sm" style={{ background: TRICKS[k].hex }}>
                  <span className="shrink-0"><TrickIcon trick={k} size={32} /></span>
                  <span className="font-semibold leading-snug"><b className="font-display">{TRICKS[k].name}.</b> {TRICKS[k].text}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="text-sm font-semibold">
            <h3 className="font-display text-lg font-semibold">Paying</h3>
            <p>Coins go first. If they don&apos;t cover it, you hand over stalls you choose. Nobody gives change, and you never owe more than you have.</p>
          </section>
        </div>
        <div className="border-t-[3px] border-ink p-3"><button type="button" className="btn btn-primary btn-small min-h-11 w-full" onClick={onClose}>Got it</button></div>
      </div>
    </div>
  );
}

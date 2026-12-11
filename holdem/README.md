# Hold'em vs Bots

No-limit Texas Hold'em against three bot opponents. Vanilla JavaScript, no
dependencies, no build step — open `index.html` and play.

**Play:** https://andyzhaohengqi-ux.github.io/holdem/

## What's in here

| File | Purpose |
|---|---|
| `engine.js` | Deck, 7-card hand evaluator, betting rounds, side pots, showdown |
| `bots.js` | Heuristic bot decisions driven by per-opponent personas |
| `main.js` | UI controller — rendering, input, animation timing |
| `index.html` / `styles.css` | The table |

## Engine details

- Full 7-card evaluator covering all ten hand classes with correct tiebreakers
- Side pots built from per-player contribution levels, with uncalled bets
  returned to the bettor rather than orphaned in the pot
- Odd chips in a split pot go to the first winner left of the button
- Three personas: Mira (tight), Kaz (aggressive, bluffs), Noor (very tight).
  Bots weigh preflop hand strength, postflop equity, pot odds, and a
  persona-specific bluff frequency.

## Tests

```sh
node test-engine.mjs
```

731 assertions, including 700 simulated hands that verify chip conservation —
every hand must end with exactly 4,000 chips on the table.

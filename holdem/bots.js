/**
 * Heuristic opponents. No lookahead, no cheating — bots only see their own
 * cards and the board, plus their own personality knobs.
 */

const CHEN_HIGH = { 14: 10, 13: 8, 12: 7, 11: 6 };

export function chenScore(hole) {
  const [a, b] = [...hole].sort((x, y) => y.rank - x.rank);
  let pts = CHEN_HIGH[a.rank] ?? a.rank / 2;
  const paired = a.rank === b.rank;
  if (paired) pts = Math.max(5, pts * 2);
  if (a.suit === b.suit) pts += 2;
  if (!paired) {
    const gap = a.rank - b.rank - 1;
    if (gap === 1) pts -= 1;
    else if (gap === 2) pts -= 2;
    else if (gap === 3) pts -= 4;
    else if (gap >= 4) pts -= 5;
    if (gap <= 1 && a.rank < 12) pts += 1;
  }
  return Math.max(0, Math.min(20, pts));
}

function straightOuts(cards) {
  const ranks = new Set(cards.map((c) => c.rank));
  if (ranks.has(14)) ranks.add(1);
  const sorted = [...ranks].sort((a, b) => a - b);
  let best = 0;
  for (let i = 0; i < sorted.length; i++) {
    let run = 1;
    for (let j = i + 1; j < sorted.length && sorted[j] === sorted[j - 1] + 1; j++) run++;
    best = Math.max(best, run);
  }
  return best;
}

/** Rough 0..1 equity proxy from made-hand category plus draw equity. */
export function postflopStrength(hole, board, evaluateFn) {
  const all = [...hole, ...board];
  const ev = evaluateFn(all);
  const base = [0.08, 0.28, 0.46, 0.60, 0.70, 0.80, 0.90, 0.97, 1.0][ev.cat];
  let bonus = 0;

  const holeRanks = hole.map((c) => c.rank);
  if (ev.cat >= 3 && holeRanks.includes(ev.tb[0])) bonus += 0.05;
  if (ev.cat === 1 && holeRanks.includes(ev.tb[0])) bonus += 0.08;
  if (ev.cat === 2 && holeRanks.includes(ev.tb[0])) bonus += 0.04;

  const suitCount = {};
  for (const c of all) suitCount[c.suit] = (suitCount[c.suit] || 0) + 1;
  const flushDraw = Object.values(suitCount).some((v) => v === 4);
  if (flushDraw && ev.cat < 5) bonus += 0.1;
  if (straightOuts(all) === 4 && ev.cat < 4) bonus += 0.06;

  return Math.max(0, Math.min(1, base + bonus));
}

function clampRaise(la, desired) {
  return Math.max(la.minRaiseTo, Math.min(Math.round(desired), la.maxRaiseTo));
}

/**
 * @returns {{action:'fold'|'check'|'call'|'raise', amount?:number}}
 */
export function decide(game, idx, evaluateFn, rnd = Math.random) {
  const p = game.seats[idx];
  const la = game.legalActions();
  if (!la) return { action: 'check' };

  const persona = p.persona || { aggr: 1, tight: 0.5, bluff: 0.08 };
  const preflop = game.board.length === 0;
  const pot = la.pot;

  const strength = preflop
    ? chenScore(p.hole) / 20
    : postflopStrength(p.hole, game.board, evaluateFn);

  // tighten or loosen the bar based on personality
  const s = Math.max(0, Math.min(1, strength + (0.5 - persona.tight) * 0.18));

  const raiseTo = (mult) => {
    const desired = game.currentBet > 0 ? game.currentBet + pot * mult : Math.max(game.bigBlind, pot * mult);
    return { action: 'raise', amount: clampRaise(la, desired * persona.aggr) };
  };

  if (preflop) {
    const raised = game.currentBet > game.bigBlind;
    if (!raised) {
      if (la.canCheck && s < 0.28) return { action: 'check' };
      if (s > 0.62) return raiseTo(0.9);
      if (s > 0.4) return { action: la.canCheck ? 'check' : 'call' };
      if (rnd() < 0.12 * persona.bluff * 6) return raiseTo(0.8);
      return la.canCheck ? { action: 'check' } : { action: 'fold' };
    }
    const odds = la.toCall / (pot + la.toCall);
    if (s > 0.8) return raiseTo(1.1);
    if (s > 0.55) return rnd() < 0.3 ? raiseTo(0.9) : { action: 'call' };
    if (s > 0.42 && odds < 0.28) return { action: 'call' };
    if (rnd() < persona.bluff * 0.4) return raiseTo(0.9);
    return la.canCheck ? { action: 'check' } : { action: 'fold' };
  }

  const odds = la.toCall > 0 ? la.toCall / (pot + la.toCall) : 0;

  if (la.canCheck) {
    if (s > 0.8 && rnd() < 0.8) return raiseTo(0.7);
    if (s > 0.58 && rnd() < 0.45) return raiseTo(0.6);
    if (s < 0.3 && rnd() < persona.bluff * 0.9) return raiseTo(0.55);
    return { action: 'check' };
  }

  if (s > 0.86 && rnd() < 0.75) return raiseTo(1.0);
  if (s > 0.64 && rnd() < 0.4) return raiseTo(0.8);
  if (s >= odds * 1.05 + 0.02) return { action: 'call' };
  if (s > 0.4 && odds < 0.22 && rnd() < 0.6) return { action: 'call' };
  if (rnd() < persona.bluff * 0.35) return raiseTo(0.85);
  return { action: 'fold' };
}

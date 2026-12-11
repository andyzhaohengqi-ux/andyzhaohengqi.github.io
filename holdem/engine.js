/**
 * Texas Hold'em engine — pure logic, no DOM.
 * Cards are { rank: 2..14, suit: 's'|'h'|'d'|'c' }.
 */

export const SUITS = ['s', 'h', 'd', 'c'];
export const RANK_LABEL = { 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const SUIT_LABEL = { s: '♠', h: '♥', d: '♦', c: '♣' };

export const CAT_NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push({ rank, suit });
  return deck;
}

export function shuffle(deck, rng = Math.random) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function combinations5(cards) {
  const out = [];
  const n = cards.length;
  for (let a = 0; a < n - 4; a++)
    for (let b = a + 1; b < n - 3; b++)
      for (let c = b + 1; c < n - 2; c++)
        for (let d = c + 1; d < n - 1; d++)
          for (let e = d + 1; e < n; e++) out.push([cards[a], cards[b], cards[c], cards[d], cards[e]]);
  return out;
}

/** Score exactly five cards. */
export function eval5(cards) {
  const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
  const flush = cards.every((c) => c.suit === cards[0].suit);

  const uniq = [...new Set(ranks)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
    else if (ranks[0] === 14 && ranks[1] === 5) straightHigh = 5;
  }

  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) || 0) + 1);
  const groups = [...counts.entries()]
    .map(([r, c]) => ({ r, c }))
    .sort((x, y) => y.c - x.c || y.r - x.r);

  if (straightHigh && flush) return { cat: 8, tb: [straightHigh] };
  if (groups[0].c === 4) return { cat: 7, tb: [groups[0].r, groups[1].r] };
  if (groups[0].c === 3 && groups[1].c === 2) return { cat: 6, tb: [groups[0].r, groups[1].r] };
  if (flush) return { cat: 5, tb: ranks };
  if (straightHigh) return { cat: 4, tb: [straightHigh] };
  if (groups[0].c === 3) return { cat: 3, tb: [groups[0].r, ...groups.slice(1).map((g) => g.r)] };
  if (groups[0].c === 2 && groups[1].c === 2) return { cat: 2, tb: [groups[0].r, groups[1].r, groups[2].r] };
  if (groups[0].c === 2) return { cat: 1, tb: [groups[0].r, ...groups.slice(1).map((g) => g.r)] };
  return { cat: 0, tb: ranks };
}

export function compareScores(a, b) {
  if (a.cat !== b.cat) return a.cat - b.cat;
  for (let i = 0; i < Math.max(a.tb.length, b.tb.length); i++) {
    const x = a.tb[i] ?? 0;
    const y = b.tb[i] ?? 0;
    if (x !== y) return x - y;
  }
  return 0;
}

/** Best five of 5-7 cards. */
export function evaluate(cards) {
  if (cards.length < 5) throw new Error('need at least 5 cards');
  if (cards.length === 5) return eval5(cards);
  let best = null;
  for (const combo of combinations5(cards)) {
    const s = eval5(combo);
    if (!best || compareScores(s, best) > 0) best = s;
  }
  return best;
}

/** The five cards that make the best hand, so the UI can highlight them. */
export function bestFive(cards) {
  let best = null;
  let bestCombo = null;
  for (const combo of combinations5(cards)) {
    const s = eval5(combo);
    if (!best || compareScores(s, best) > 0) {
      best = s;
      bestCombo = combo;
    }
  }
  return bestCombo;
}

export function describeScore(score) {
  const L = RANK_LABEL;
  const t = score.tb;
  switch (score.cat) {
    case 8: return t[0] === 14 ? 'Royal flush' : `Straight flush, ${L[t[0]]} high`;
    case 7: return `Four of a kind, ${L[t[0]]}s`;
    case 6: return `Full house, ${L[t[0]]}s over ${L[t[1]]}s`;
    case 5: return `Flush, ${L[t[0]]} high`;
    case 4: return `Straight, ${L[t[0]]} high`;
    case 3: return `Three of a kind, ${L[t[0]]}s`;
    case 2: return `Two pair, ${L[t[0]]}s and ${L[t[1]]}s`;
    case 1: return `Pair of ${L[t[0]]}s`;
    default: return `${L[t[0]]} high`;
  }
}

/**
 * Split committed chips into main + side pots.
 * Chips that nobody matched are returned to their owner instead of forming a pot.
 * @returns {{pots: Array<{amount:number, eligible:number[]}>, refunds: Array<{idx:number, amount:number}>}}
 */
export function buildPots(players) {
  const levels = [...new Set(players.map((p) => p.committed).filter((c) => c > 0))].sort((a, b) => a - b);
  const pots = [];
  const refunds = [];
  let prev = 0;

  for (const level of levels) {
    const contributors = [];
    players.forEach((p, i) => {
      if (p.committed >= level) contributors.push({ p, i });
    });

    // only one player reached this level — that slice was never called
    if (contributors.length === 1) {
      const slice = level - prev;
      if (slice > 0) refunds.push({ idx: contributors[0].i, amount: slice });
      prev = level;
      continue;
    }

    let amount = 0;
    const eligible = [];
    for (const { p, i } of contributors) {
      amount += level - prev;
      if (!p.folded) eligible.push(i);
    }
    if (amount > 0) pots.push({ amount, eligible });
    prev = level;
  }

  // merge adjacent pots that share the same eligible set
  const merged = [];
  for (const pot of pots) {
    const last = merged[merged.length - 1];
    if (last && last.eligible.length === pot.eligible.length && last.eligible.every((v, i) => v === pot.eligible[i])) {
      last.amount += pot.amount;
    } else merged.push({ ...pot, eligible: [...pot.eligible] });
  }
  return { pots: merged, refunds };
}

export class Holdem {
  constructor(opts = {}) {
    const {
      players = [
        { name: 'You', isBot: false },
        { name: 'Mira', isBot: true },
        { name: 'Kaz', isBot: true },
        { name: 'Noor', isBot: true },
      ],
      startingStack = 1000,
      smallBlind = 10,
      bigBlind = 20,
      rng = Math.random,
      onEvent = () => {},
    } = opts;

    this.smallBlind = smallBlind;
    this.bigBlind = bigBlind;
    this.rng = rng;
    this.onEvent = onEvent;
    this.seats = players.map((p, i) => ({
      id: i,
      name: p.name,
      isBot: !!p.isBot,
      stack: startingStack,
      hole: [],
      folded: false,
      allIn: false,
      committed: 0,
      roundCommitted: 0,
      hasActed: false,
      out: false,
      lastAction: '',
      revealed: false,
    }));
    this.dealerIdx = -1;
    this.handNo = 0;
    this.board = [];
    this.pot = 0;
    this.street = 'idle';
    this.currentBet = 0;
    this.minRaise = bigBlind;
    this.actorIdx = -1;
    this.handOver = true;
    this.results = null;
  }

  get active() {
    return this.seats.filter((p) => !p.out);
  }

  get alive() {
    return this.seats.filter((p) => !p.out && !p.folded);
  }

  emit(type, data = {}) {
    this.onEvent({ type, ...data });
  }

  seatAfter(idx, pred) {
    for (let k = 1; k <= this.seats.length; k++) {
      const i = (idx + k) % this.seats.length;
      if (pred(this.seats[i])) return i;
    }
    return -1;
  }

  startHand() {
    this.handNo += 1;
    this.board = [];
    this.pot = 0;
    this.results = null;
    this.handOver = false;
    this.street = 'preflop';
    this.deck = shuffle(createDeck(), this.rng);

    for (const p of this.seats) {
      p.hole = [];
      p.folded = p.out;
      p.allIn = false;
      p.committed = 0;
      p.roundCommitted = 0;
      p.hasActed = false;
      p.lastAction = '';
      p.revealed = false;
      p.won = 0;
    }

    const contenders = this.seats.filter((p) => !p.out);
    if (contenders.length < 2) {
      this.handOver = true;
      this.street = 'over';
      this.emit('gameover', { winner: contenders[0] });
      return;
    }

    this.dealerIdx = this.seatAfter(this.dealerIdx, (p) => !p.out);
    const headsUp = contenders.length === 2;

    const sbIdx = headsUp ? this.dealerIdx : this.seatAfter(this.dealerIdx, (p) => !p.out);
    const bbIdx = this.seatAfter(sbIdx, (p) => !p.out);

    this.emit('handstart', { handNo: this.handNo, dealerIdx: this.dealerIdx, sbIdx, bbIdx });

    this.postBlind(sbIdx, this.smallBlind, 'small blind');
    this.postBlind(bbIdx, this.bigBlind, 'big blind');

    this.currentBet = this.bigBlind;
    this.minRaise = this.bigBlind;

    // deal two cards each, starting left of the dealer
    for (let round = 0; round < 2; round++) {
      let i = this.dealerIdx;
      for (let k = 0; k < contenders.length; k++) {
        i = this.seatAfter(i, (p) => !p.out);
        this.seats[i].hole.push(this.deck.pop());
      }
    }

    this.actorIdx = headsUp ? this.dealerIdx : this.seatAfter(bbIdx, (p) => !p.out && !p.allIn);

    this.maybeAdvance();
  }

  postBlind(idx, amount, label) {
    const p = this.seats[idx];
    const pay = Math.min(amount, p.stack);
    p.stack -= pay;
    p.committed += pay;
    p.roundCommitted += pay;
    this.pot += pay;
    if (p.stack === 0) p.allIn = true;
    p.lastAction = label;
    this.emit('blind', { idx, amount: pay, label });
  }

  /** What the seat to act may legally do. */
  legalActions() {
    const p = this.seats[this.actorIdx];
    if (!p || this.handOver) return null;
    const toCall = Math.max(0, this.currentBet - p.roundCommitted);
    const maxTo = p.roundCommitted + p.stack;
    const minTo = Math.min(this.currentBet + this.minRaise, maxTo);
    return {
      toCall: Math.min(toCall, p.stack),
      canCheck: toCall === 0,
      canCall: toCall > 0 && p.stack > 0,
      canRaise: maxTo > this.currentBet,
      minRaiseTo: minTo,
      maxRaiseTo: maxTo,
      pot: this.pot,
    };
  }

  act(action, amount = 0) {
    if (this.handOver) return;
    const idx = this.actorIdx;
    const p = this.seats[idx];
    if (!p) return;

    if (action === 'fold') {
      p.folded = true;
      p.lastAction = 'fold';
      this.emit('action', { idx, action: 'fold' });
    } else if (action === 'check') {
      if (p.roundCommitted !== this.currentBet) return this.act('call');
      p.lastAction = 'check';
      this.emit('action', { idx, action: 'check' });
    } else if (action === 'call') {
      const toCall = Math.max(0, this.currentBet - p.roundCommitted);
      const pay = Math.min(toCall, p.stack);
      this.commit(p, pay);
      p.lastAction = pay === 0 ? 'check' : p.allIn ? 'all in' : 'call';
      this.emit('action', { idx, action: 'call', amount: pay });
    } else if (action === 'raise') {
      const maxTo = p.roundCommitted + p.stack;
      let target = Math.min(Math.max(amount, this.currentBet + this.minRaise), maxTo);
      if (target <= this.currentBet && maxTo > this.currentBet) target = Math.min(this.currentBet + this.minRaise, maxTo);
      const pay = target - p.roundCommitted;
      if (pay <= 0) return this.act('call');
      this.commit(p, pay);
      const raiseSize = target - this.currentBet;
      if (target > this.currentBet) {
        if (raiseSize >= this.minRaise) this.minRaise = raiseSize;
        this.currentBet = target;
        for (const other of this.seats) {
          if (other !== p && !other.folded && !other.allIn && !other.out) other.hasActed = false;
        }
      }
      p.lastAction = p.allIn ? 'all in' : this.board.length ? 'bet' : 'raise';
      this.emit('action', { idx, action: 'raise', amount: target, allIn: p.allIn });
    } else {
      return;
    }

    p.hasActed = true;
    this.maybeAdvance();
  }

  commit(p, amount) {
    const pay = Math.min(amount, p.stack);
    p.stack -= pay;
    p.committed += pay;
    p.roundCommitted += pay;
    this.pot += pay;
    if (p.stack === 0) p.allIn = true;
    return pay;
  }

  /** Decide whether to advance the turn, the street, or end the hand. */
  maybeAdvance() {
    if (this.handOver) return;

    const alive = this.alive;
    if (alive.length === 1) return this.finishWithoutShowdown(alive[0]);

    const needAction = alive.filter((p) => !p.allIn && (!p.hasActed || p.roundCommitted !== this.currentBet));
    if (needAction.length === 0) return this.endStreet();

    const next = this.seatAfter(this.actorIdx, (p) => !p.out && !p.folded && !p.allIn);
    if (next === -1) return this.endStreet();
    this.actorIdx = next;

    // if the only players who could still act are all-in, run it out
    const canAct = this.alive.filter((p) => !p.allIn);
    if (canAct.length <= 1 && canAct.every((p) => p.hasActed && p.roundCommitted === this.currentBet)) {
      return this.endStreet();
    }
  }

  endStreet() {
    const alive = this.alive;
    for (const p of this.seats) {
      p.roundCommitted = 0;
      p.hasActed = false;
      if (!p.folded && !p.out && p.lastAction !== 'all in') p.lastAction = '';
    }
    this.currentBet = 0;
    this.minRaise = this.bigBlind;

    const canStillAct = alive.filter((p) => !p.allIn);
    const done = this.street === 'river' || canStillAct.length <= 1;

    if (this.street === 'preflop') this.dealBoard(3);
    else if (this.street === 'flop') this.dealBoard(1);
    else if (this.street === 'turn') this.dealBoard(1);

    if (done || this.street === 'river') {
      // deal any remaining community cards, then show down
      while (this.board.length < 5) this.board.push(this.deck.pop());
      return this.showdown();
    }

    this.actorIdx = this.seatAfter(this.dealerIdx, (p) => !p.out && !p.folded && !p.allIn);
    if (this.actorIdx === -1) return this.showdown();
    this.emit('street', { street: this.street });
    this.maybeAdvance();
  }

  dealBoard(n) {
    for (let i = 0; i < n; i++) this.board.push(this.deck.pop());
    this.street = this.board.length === 3 ? 'flop' : this.board.length === 4 ? 'turn' : 'river';
    this.emit('street', { street: this.street, board: this.board.slice() });
  }

  finishWithoutShowdown(winner) {
    const { refunds } = buildPots(this.seats);
    for (const r of refunds) {
      this.seats[r.idx].stack += r.amount;
      this.pot -= r.amount;
    }
    const amount = this.pot;
    winner.stack += amount;
    winner.won = amount;
    this.pot = 0;
    this.handOver = true;
    this.street = 'over';
    this.results = { type: 'fold', winners: [{ idx: winner.id, amount }], pots: [{ amount, eligible: [winner.id] }], refunds };
    this.emit('handend', this.results);
  }

  showdown() {
    const alive = this.alive;
    const scores = new Map();
    for (const p of alive) {
      p.revealed = true;
      scores.set(p.id, evaluate([...p.hole, ...this.board]));
    }

    const { pots, refunds } = buildPots(this.seats);
    for (const r of refunds) {
      this.seats[r.idx].stack += r.amount;
      this.seats[r.idx].won = (this.seats[r.idx].won || 0) + r.amount;
      this.pot -= r.amount;
    }

    const payouts = [];
    let potIndex = 0;
    for (const pot of pots) {
      potIndex += 1;
      // normally only non-folded contributors can win; if everyone at this
      // level folded, the remaining live hands contest it instead
      let contenders = pot.eligible.filter((i) => !this.seats[i].folded);
      if (!contenders.length) contenders = alive.map((p) => p.id);
      if (!contenders.length) continue;

      let best = null;
      for (const i of contenders) {
        const s = scores.get(i);
        if (!best || compareScores(s, best) > 0) best = s;
      }
      const winners = contenders.filter((i) => compareScores(scores.get(i), best) === 0);
      const share = Math.floor(pot.amount / winners.length);
      let remainder = pot.amount - share * winners.length;
      // odd chips go to the first winner left of the button
      const ordered = [...winners].sort((a, b) => {
        const da = (a - this.dealerIdx + this.seats.length) % this.seats.length;
        const db = (b - this.dealerIdx + this.seats.length) % this.seats.length;
        return da - db;
      });
      for (const i of winners) {
        let amt = share;
        if (remainder > 0) {
          if (ordered[0] === i) amt += remainder;
          remainder = 0;
        }
        this.seats[i].stack += amt;
        this.seats[i].won = (this.seats[i].won || 0) + amt;
        payouts.push({ idx: i, amount: amt, pot: potIndex });
      }
    }

    this.pot = 0;
    this.handOver = true;
    this.street = 'over';
    this.results = {
      type: 'showdown',
      scores: Object.fromEntries([...scores].map(([k, v]) => [k, { cat: v.cat, tb: v.tb, text: describeScore(v) }])),
      pots,
      refunds,
      payouts,
      winners: payouts.map((p) => ({ idx: p.idx, amount: p.amount })),
    };
    this.emit('handend', this.results);
  }

  /** Remove broke players; returns true when the table is done. */
  settle() {
    for (const p of this.seats) {
      if (p.stack <= 0 && !p.out) {
        p.out = true;
        this.emit('busted', { idx: p.id });
      }
    }
    const left = this.seats.filter((p) => !p.out);
    return left.length <= 1 ? left[0] || null : null;
  }

  rebuy(idx, amount = 1000) {
    const p = this.seats[idx];
    if (!p) return;
    p.stack += amount;
    p.out = false;
  }
}

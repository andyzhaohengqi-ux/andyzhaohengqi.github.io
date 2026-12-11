import { evaluate, eval5, compareScores, buildPots, Holdem, describeScore } from './engine.js';
import { decide } from './bots.js';

let pass = 0;
const fails = [];
function ok(cond, label, extra) {
  if (cond) pass++;
  else fails.push(label + (extra ? ' :: ' + extra : ''));
}

const C = (s) => {
  const map = { A: 14, K: 13, Q: 12, J: 11, T: 10 };
  const rank = map[s[0]] ?? parseInt(s[0], 10);
  return { rank, suit: s[1] };
};
const H = (str) => str.split(' ').map(C);

// --- evaluator ------------------------------------------------------------
ok(eval5(H('As Ks Qs Js Ts')).cat === 8, 'royal flush category');
ok(eval5(H('As Ks Qs Js Ts')).tb[0] === 14, 'royal flush high');
ok(eval5(H('5s 4s 3s 2s As')).cat === 8, 'steel wheel is straight flush');
ok(eval5(H('9h 9d 9c 9s 2d')).cat === 7, 'quads');
ok(eval5(H('Kh Kd Kc 4s 4d')).cat === 6, 'full house');
ok(eval5(H('Ah 9h 7h 4h 2h')).cat === 5, 'flush');
ok(eval5(H('9s 8d 7c 6h 5s')).cat === 4, 'straight');
ok(eval5(H('As 2d 3c 4h 5s')).cat === 4, 'wheel straight');
ok(eval5(H('As 2d 3c 4h 5s')).tb[0] === 5, 'wheel high card is five');
ok(eval5(H('7s 7d 7c 2h 5s')).cat === 3, 'trips');
ok(eval5(H('7s 7d 4c 4h 5s')).cat === 2, 'two pair');
ok(eval5(H('7s 7d Kc 4h 5s')).cat === 1, 'one pair');
ok(eval5(H('7s 2d Kc 4h 9s')).cat === 0, 'high card');

ok(compareScores(eval5(H('As Ad Kc 4h 5s')), eval5(H('Ks Kd Ac 4h 5s'))) > 0, 'aces beat kings');
ok(compareScores(eval5(H('7s 7d 7c 2h 5s')), eval5(H('7s 7d 4c 4h 5s'))) > 0, 'trips beat two pair');
ok(compareScores(eval5(H('9s 8d 7c 6h 5s')), eval5(H('9s 8d 7c 6h 4s'))) > 0, 'straight kicker irrelevant, high wins');
ok(compareScores(eval5(H('Ah 9h 7h 4h 2h')), eval5(H('Kh 9h 7h 4h 2h'))) > 0, 'flush by high card');
ok(compareScores(eval5(H('2s 2d 3c 3h 9s')), eval5(H('2s 2d 3c 3h 9s'))) === 0, 'identical hands tie');

// 7-card best-five
const seven = H('As Ks Qs Js Ts 2d 3c');
ok(evaluate(seven).cat === 8, '7-card finds royal flush');
const sevenPair = H('As Ad 3c 3h 9s 2d 7c');
ok(evaluate(sevenPair).cat === 2 && evaluate(sevenPair).tb[0] === 14, '7-card finds two pair');
ok(describeScore(evaluate(sevenPair)) === 'Two pair, As and 3s', 'describe two pair', describeScore(evaluate(sevenPair)));

// --- side pots ------------------------------------------------------------
{
  const players = [
    { committed: 100, folded: false },
    { committed: 300, folded: false },
    { committed: 300, folded: true },
    { committed: 50, folded: false },
  ];
  const { pots, refunds } = buildPots(players);
  const total = pots.reduce((a, p) => a + p.amount, 0) + refunds.reduce((a, r) => a + r.amount, 0);
  ok(total === 750, 'side pot total equals contributions', String(total));
  ok(pots.length === 3, 'three pot levels', JSON.stringify(pots.map((p) => p.amount)));
  ok(pots[0].amount === 200, 'main pot = 4 x 50', String(pots[0].amount));
  ok(pots[1].amount === 150, 'second pot = 3 x 50', String(pots[1].amount));
  ok(pots[2].amount === 400 && pots[2].eligible.length === 1, 'top pot only player 1 eligible');
  ok(refunds.length === 0, 'nothing uncalled here', JSON.stringify(refunds));

  // uncalled bet is returned, not orphaned
  const r2 = buildPots([
    { committed: 500, folded: false },
    { committed: 120, folded: false },
  ]);
  ok(r2.refunds.length === 1 && r2.refunds[0].amount === 380, 'uncalled 380 returned', JSON.stringify(r2.refunds));
  ok(r2.pots[0].amount === 240, 'matched pot = 2 x 120', String(r2.pots[0].amount));
}

// --- engine drives to completion with random legal actions -----------------
function rngFactory(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function playRandom(hands, seed) {
  const rng = rngFactory(seed);
  const g = new Holdem({ rng });
  let completed = 0;
  let guard = 0;
  for (let h = 0; h < hands; h++) {
    g.startHand();
    let steps = 0;
    while (!g.handOver && steps++ < 500) {
      const la = g.legalActions();
      if (!la) break;
      const r = rng();
      if (r < 0.18) g.act('fold');
      else if (r < 0.42 && la.canRaise) {
        const span = la.maxRaiseTo - la.minRaiseTo;
        g.act('raise', la.minRaiseTo + Math.floor(rng() * (span + 1)));
      } else if (la.canCheck) g.act('check');
      else g.act('call');
    }
    if (g.handOver) completed++;
    const chips = g.seats.reduce((a, p) => a + p.stack, 0) + g.pot;
    ok(chips === 4000, 'chip conservation hand ' + h, String(chips));
    if (g.seats.filter((p) => !p.out).length < 2) {
      for (const p of g.seats) {
        p.stack = 1000;
        p.out = false;
      }
    }
    if (++guard > 100000) break;
  }
  return completed;
}

const done = playRandom(400, 12345);
ok(done === 400, 'all random hands terminated', String(done));

// --- bots never crash or stall -------------------------------------------
function playBots(hands, seed) {
  const rng = rngFactory(seed);
  const g = new Holdem({
    rng,
    players: [
      { name: 'A', isBot: true },
      { name: 'B', isBot: true },
      { name: 'C', isBot: true },
      { name: 'D', isBot: true },
    ],
  });
  g.seats.forEach((p, i) => (p.persona = { aggr: 0.8 + i * 0.2, tight: 0.3 + i * 0.15, bluff: 0.06 + i * 0.03 }));
  let completed = 0;
  for (let h = 0; h < hands; h++) {
    g.startHand();
    let steps = 0;
    while (!g.handOver && steps++ < 400) {
      const idx = g.actorIdx;
      if (idx < 0) break;
      const d = decide(g, idx, evaluate, rng);
      g.act(d.action, d.amount);
    }
    if (g.handOver) completed++;
    const chips = g.seats.reduce((a, p) => a + p.stack, 0) + g.pot;
    ok(chips === 4000, 'bot chips conserved hand ' + h, String(chips));
    if (g.seats.filter((p) => !p.out).length < 2) {
      for (const p of g.seats) {
        p.stack = 1000;
        p.out = false;
      }
    }
  }
  return completed;
}

const botDone = playBots(300, 999);
ok(botDone === 300, 'all bot hands terminated', String(botDone));

// --- report ---------------------------------------------------------------
if (fails.length) {
  console.log(`FAILED ${fails.length} / ${pass + fails.length}`);
  for (const f of fails.slice(0, 20)) console.log('  ✗', f);
  process.exit(1);
} else {
  console.log(`All ${pass} checks passed.`);
}

import { Holdem, RANK_LABEL, SUIT_LABEL, evaluate, describeScore, bestFive } from './engine.js';
import { decide } from './bots.js';

const BOTS = [
  { name: 'Mira', persona: { aggr: 0.9, tight: 0.62, bluff: 0.06 } },
  { name: 'Kaz', persona: { aggr: 1.35, tight: 0.3, bluff: 0.2 } },
  { name: 'Noor', persona: { aggr: 0.72, tight: 0.78, bluff: 0.04 } },
];

const SEAT_CLASS = ['seat-bottom', 'seat-left', 'seat-top', 'seat-right'];
const HERO = 0;
const STARTING_STACK = 1000;

const $ = (id) => document.getElementById(id);
const el = {
  seats: $('seats'),
  board: $('board'),
  pot: $('pot-amount'),
  street: $('street-label'),
  hint: $('hint'),
  handLabel: $('hand-label'),
  fold: $('btn-fold'),
  call: $('btn-call'),
  raise: $('btn-raise'),
  raisePanel: $('raise-panel'),
  raiseSlider: $('raise-slider'),
  raiseValue: $('raise-value'),
  raiseCaption: $('raise-caption'),
  confirm: $('btn-confirm'),
  yourHand: $('your-hand'),
  logList: $('log-list'),
  logPanel: $('log-panel'),
  overlay: $('overlay'),
  modalTitle: $('modal-title'),
  modalBody: $('modal-body'),
  modalPrimary: $('modal-primary'),
  modalSecondary: $('modal-secondary'),
};

let game = null;
let runId = 0;
let raising = false;
let timers = new Set();

const fmt = (n) => Math.round(n).toLocaleString('en-US');
const nameOf = (i) => game.seats[i]?.name ?? '—';
// "You win" vs "Mira wins"
const wins = (i) => (i === HERO ? 'win' : 'wins');
const cardKey = (c) => (c ? RANK_LABEL[c.rank] + c.suit : '');

function later(fn, ms) {
  const id = setTimeout(() => {
    timers.delete(id);
    fn();
  }, ms);
  timers.add(id);
  return id;
}
function clearTimers() {
  for (const id of timers) clearTimeout(id);
  timers.clear();
}

/* ------------------------------------------------------------------ setup */

function newGame() {
  runId += 1;
  clearTimers();
  hideModal();
  raising = false;

  game = new Holdem({
    players: [{ name: 'You', isBot: false }, ...BOTS.map((b) => ({ name: b.name, isBot: true }))],
    startingStack: STARTING_STACK,
    smallBlind: 10,
    bigBlind: 20,
    onEvent: handleEvent,
  });
  game.seats.forEach((p, i) => {
    if (BOTS[i - 1]) p.persona = BOTS[i - 1].persona;
  });

  window.holdem = game; // handy for poking at state from the console
  buildSeats();
  el.logList.innerHTML = '';
  el.yourHand.textContent = '';
  boardSig = '';
  startHand();
}

function startHand() {
  const rid = runId;
  frozenPot = null;
  game.startHand();
  render();
  if (game.handOver) {
    // fewer than two players with chips
    const champ = game.seats.find((p) => !p.out);
    showModal('win', champ && champ.id === HERO ? 'Table cleared' : 'Table over');
    return;
  }
  el.handLabel.textContent = `Hand ${game.handNo}`;
  tick(rid);
}

/* --------------------------------------------------------------- the loop */

function tick(rid = runId) {
  if (rid !== runId) return;
  render();

  if (game.handOver) {
    onHandOver(rid);
    return;
  }
  const idx = game.actorIdx;
  const actor = game.seats[idx];
  if (!actor) return;

  if (actor.isBot) {
    disableControls();
    el.hint.innerHTML = `<strong>${actor.name}</strong> is thinking…`;
    later(() => {
      if (rid !== runId || game.handOver || game.actorIdx !== idx) return;
      const d = decide(game, idx, evaluate);
      game.act(d.action, d.amount);
      tick(rid);
    }, 620 + Math.random() * 620);
  } else {
    showHumanControls();
  }
}

function onHandOver(rid) {
  const res = game.results;
  let text = '';

  if (res) {
    const paid = (res.payouts || []).reduce((a, p) => a + p.amount, 0);
    const refunded = (res.refunds || []).reduce((a, r) => a + r.amount, 0);
    frozenPot = paid + refunded || (res.winners || []).reduce((a, w) => a + w.amount, 0);
  }

  if (res?.type === 'showdown') {
    const best = new Map();
    for (const pay of res.payouts) {
      const cur = best.get(pay.idx) || 0;
      best.set(pay.idx, cur + pay.amount);
    }
    const parts = [...best.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([i, amt]) => `${nameOf(i)} ${wins(i)} ${fmt(amt)}${res.scores[i] ? ` · ${res.scores[i].text}` : ''}`);
    text = parts.join('  |  ');
  } else if (res?.winners?.length) {
    const w = res.winners[0];
    text = `${nameOf(w.idx)} ${wins(w.idx)} ${fmt(w.amount)} · everyone folded`;
  }
  render();

  el.hint.textContent = text;
  el.hint.className = 'hint result';
  disableControls();

  later(() => {
    if (rid !== runId) return;
    el.hint.className = 'hint';
    const champion = game.settle();
    render();

    if (game.seats[HERO].out) {
      showModal('bust');
      return;
    }
    if (champion) {
      showModal('win', champion.id === HERO ? 'Table cleared' : 'Table over');
      return;
    }
    startHand();
  }, 2900);
}

/* ---------------------------------------------------------------- render */

function buildSeats() {
  holeSigs.clear();
  el.seats.innerHTML = '';
  game.seats.forEach((p, i) => {
    const node = document.createElement('div');
    node.className = `seat ${SEAT_CLASS[i] ?? 'seat-bottom'} ${p.isBot ? 'is-bot' : 'is-hero'}`;
    node.dataset.seat = String(i);
    node.innerHTML = `
      <div class="hole"></div>
      <div class="plate">
        <div class="avatar">${p.name.slice(0, 1).toUpperCase()}</div>
        <div class="who"><span class="name"></span><span class="stack"></span></div>
        <span class="dealer-btn" hidden>D</span>
      </div>
      <div class="bet"></div>
      <div class="badge"></div>`;
    el.seats.appendChild(node);
  });
}

let boardSig = '';
let frozenPot = null;

function render() {
  if (!game) return;
  el.pot.textContent = fmt(frozenPot ?? game.pot);
  el.street.textContent = game.handOver && game.street === 'over' ? '' : streetName();
  renderBoard();
  game.seats.forEach((p, i) => renderSeat(p, i));
  renderYourHand();
}

function streetName() {
  const map = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River' };
  return map[game.street] ?? '';
}

function winningKeys() {
  const res = game.results;
  if (!res || res.type !== 'showdown') return new Set();
  const winners = new Set(res.payouts.map((p) => p.idx));
  const keys = new Set();
  for (const i of winners) {
    const p = game.seats[i];
    if (!p.hole.length || !game.board.length) continue;
    const five = bestFive([...p.hole, ...game.board]);
    for (const c of five) keys.add(cardKey(c));
  }
  return keys;
}

function renderBoard() {
  const sig = game.board.map(cardKey).join(',') + '|' + (game.results ? 'r' : '');
  if (sig === boardSig && el.board.children.length === 5) return;
  const prevCount = boardSig.split(',').filter(Boolean).length;
  boardSig = sig;

  const win = winningKeys();
  el.board.innerHTML = '';
  for (let i = 0; i < 5; i++) {
    const c = game.board[i];
    if (!c) {
      const slot = document.createElement('div');
      slot.className = 'card lg slot';
      el.board.appendChild(slot);
      continue;
    }
    const node = makeCard(c, { lg: true });
    if (i >= prevCount) node.classList.add('new');
    if (win.has(cardKey(c))) node.classList.add('win');
    else if (win.size) node.classList.add('dim');
    el.board.appendChild(node);
  }
}

function makeCard(card, { lg = false, back = false, small = false } = {}) {
  const node = document.createElement('div');
  node.className = 'card' + (lg ? ' lg' : '') + (back ? ' back' : '');
  if (!back) {
    const red = card.suit === 'h' || card.suit === 'd';
    if (red) node.classList.add('red');
    node.innerHTML = `<span class="r">${RANK_LABEL[card.rank]}</span><span class="s">${SUIT_LABEL[card.suit]}</span>`;
  }
  if (small) node.style.setProperty('--cw', '32px');
  return node;
}

let holeSigs = new Map();

function renderSeat(p, i) {
  const node = el.seats.children[i];
  if (!node) return;

  const isActor = !game.handOver && game.actorIdx === i;
  const isWinner = game.results?.payouts?.some((x) => x.idx === i) && game.results.type === 'showdown';
  node.classList.toggle('active', isActor);
  node.classList.toggle('folded', p.folded && !p.out);
  node.classList.toggle('out', p.out);
  node.classList.toggle('winner', !!isWinner);

  node.querySelector('.name').textContent = p.name;
  node.querySelector('.stack').textContent = p.out ? 'out' : fmt(p.stack);
  node.querySelector('.dealer-btn').hidden = game.dealerIdx !== i;

  // hole cards
  const sig = p.hole.map(cardKey).join(',') + '|' + (p.revealed ? 'v' : 'h') + '|' + (p.out ? 'o' : '');
  if (holeSigs.get(i) !== sig) {
    holeSigs.set(i, sig);
    const hole = node.querySelector('.hole');
    hole.innerHTML = '';
    const win = winningKeys();
    for (const c of p.hole) {
      const showFace = !p.isBot || p.revealed;
      const card = makeCard(c, { back: !showFace });
      if (!p.isBot && !p.revealed) card.classList.add('new');
      if (win.has(cardKey(c))) card.classList.add('win');
      else if (win.size && p.revealed) card.classList.add('dim');
      hole.appendChild(card);
    }
  }

  const bet = node.querySelector('.bet');
  if (p.roundCommitted > 0) {
    bet.textContent = fmt(p.roundCommitted);
    bet.classList.add('show');
  } else {
    bet.classList.remove('show');
  }

  const badge = node.querySelector('.badge');
  let label = '';
  if (p.out) label = 'sitting out';
  else if (p.folded) label = 'folded';
  else if (p.allIn) label = 'all in';
  else if (p.lastAction && p.lastAction !== 'fold') label = p.lastAction;
  badge.textContent = label;
}

function renderYourHand() {
  const me = game.seats[HERO];
  if (!me || !me.hole.length || me.folded || me.out) {
    el.yourHand.textContent = '';
    return;
  }
  if (!game.board.length) {
    el.yourHand.textContent = `${RANK_LABEL[me.hole[0].rank]}${SUIT_LABEL[me.hole[0].suit]}  ${RANK_LABEL[me.hole[1].rank]}${SUIT_LABEL[me.hole[1].suit]}`;
    return;
  }
  try {
    el.yourHand.textContent = describeScore(evaluate([...me.hole, ...game.board]));
  } catch {
    el.yourHand.textContent = '';
  }
}

/* --------------------------------------------------------------- controls */

function disableControls() {
  el.fold.disabled = true;
  el.call.disabled = true;
  el.raise.disabled = true;
  el.raisePanel.hidden = true;
  raising = false;
  document.body.classList.remove('raising');
}

function showHumanControls() {
  const la = game.legalActions();
  if (!la) return disableControls();

  el.fold.disabled = false;
  el.call.disabled = false;
  el.raise.disabled = !la.canRaise;

  el.call.querySelector('span').textContent = la.canCheck ? 'Check' : `Call ${fmt(la.toCall)}`;
  el.raise.querySelector('span').textContent = la.canCheck ? 'Bet' : 'Raise';

  const toCall = la.toCall;
  el.hint.innerHTML = toCall > 0
    ? `Your turn — <strong>${fmt(toCall)}</strong> to call, pot ${fmt(la.pot)}`
    : `Your turn — you can check, pot ${fmt(la.pot)}`;

  if (raising) syncRaisePanel();
}

function openRaise() {
  const la = game.legalActions();
  if (!la || !la.canRaise) return;
  raising = true;
  el.raisePanel.hidden = false;
  document.body.classList.add('raising');
  el.raiseSlider.min = String(la.minRaiseTo);
  el.raiseSlider.max = String(la.maxRaiseTo);
  const span = la.maxRaiseTo - la.minRaiseTo;
  el.raiseSlider.step = String(span <= 20 ? 1 : 10);
  const target = Math.min(la.maxRaiseTo, Math.max(la.minRaiseTo, la.minRaiseTo));
  el.raiseSlider.value = String(target);
  el.raiseCaption.textContent = la.canCheck ? 'Bet' : 'Raise to';
  syncRaisePanel();
}

function syncRaisePanel() {
  const v = Number(el.raiseSlider.value);
  el.raiseValue.textContent = fmt(v);
}

function commitRaise(value) {
  const la = game.legalActions();
  if (!la) return;
  const amt = Math.max(la.minRaiseTo, Math.min(Number(value) || la.minRaiseTo, la.maxRaiseTo));
  raising = false;
  el.raisePanel.hidden = true;
  document.body.classList.remove('raising');
  game.act('raise', amt);
  tick(runId);
}

function humanAct(action) {
  if (game.handOver || game.actorIdx !== HERO) return;
  raising = false;
  el.raisePanel.hidden = true;
  document.body.classList.remove('raising');
  game.act(action);
  tick(runId);
}

/* ------------------------------------------------------------------- log */

function log(text, cls = '') {
  const li = document.createElement('li');
  if (cls) li.className = cls;
  li.innerHTML = text;
  el.logList.appendChild(li);
  while (el.logList.children.length > 220) el.logList.removeChild(el.logList.firstChild);
  el.logList.scrollTop = el.logList.scrollHeight;
}

function handleEvent(e) {
  const strong = (i) => `<strong>${nameOf(i)}</strong>`;
  // "You check" vs "Mira checks"
  const verb = (base, i) => (i === HERO ? base : base + 's');
  switch (e.type) {
    case 'handstart':
      log(`Hand ${e.handNo} · dealer ${nameOf(e.dealerIdx)}`, 'hand');
      break;
    case 'blind':
      log(`${strong(e.idx)} posts ${e.label} ${fmt(e.amount)}`);
      break;
    case 'action': {
      const p = game.seats[e.idx];
      if (e.action === 'fold') log(`${strong(e.idx)} ${verb('fold', e.idx)}`);
      else if (e.action === 'check') log(`${strong(e.idx)} ${verb('check', e.idx)}`);
      else if (e.action === 'call') log(`${strong(e.idx)} ${verb('call', e.idx)} ${fmt(e.amount)}${p.allIn ? ' (all in)' : ''}`);
      else if (e.action === 'raise') {
        const phrase = game.board.length ? verb('bet', e.idx) : verb('raise', e.idx) + ' to';
        log(`${strong(e.idx)} ${phrase} ${fmt(e.amount)}${e.allIn ? ' (all in)' : ''}`);
      }
      break;
    }
    case 'street': {
      const cards = game.board.map((c) => `${RANK_LABEL[c.rank]}${SUIT_LABEL[c.suit]}`).join(' ');
      const names = { flop: 'Flop', turn: 'Turn', river: 'River' };
      if (names[e.street]) log(`${names[e.street]} — ${cards}`, 'hand');
      break;
    }
    case 'handend': {
      if (e.type === 'showdown') {
        const totals = new Map();
        for (const pay of e.payouts) totals.set(pay.idx, (totals.get(pay.idx) || 0) + pay.amount);
        for (const [i, amt] of totals) {
          const txt = e.scores?.[i]?.text;
          log(`${strong(i)} ${wins(i)} ${fmt(amt)}${txt ? ' with ' + txt : ''}`, 'result');
        }
      } else if (e.winners?.length) {
        log(`${strong(e.winners[0].idx)} ${wins(e.winners[0].idx)} ${fmt(e.winners[0].amount)} — everyone folded`, 'result');
      }
      break;
    }
    case 'busted':
      log(`${strong(e.idx)} is out of chips`);
      break;
    default:
      break;
  }
}

/* ---------------------------------------------------------------- modals */

let modalKind = null;

function showModal(kind, title) {
  modalKind = kind;
  el.overlay.hidden = false;
  if (kind === 'bust') {
    el.modalTitle.textContent = 'Out of chips';
    el.modalBody.textContent = 'You ran out of chips. Rebuy for 1,000 and get back in, or start a fresh table.';
    el.modalPrimary.textContent = 'Rebuy 1,000';
  } else {
    el.modalTitle.textContent = title || 'Table over';
    el.modalBody.textContent =
      title === 'Table cleared'
        ? 'You took every chip on the table. Nicely played.'
        : 'The table has been reduced to a single player.';
    el.modalPrimary.textContent = 'Play again';
  }
}

function hideModal() {
  el.overlay.hidden = true;
  modalKind = null;
}

el.modalPrimary.addEventListener('click', () => {
  if (modalKind === 'bust') {
    hideModal();
    game.rebuy(HERO, STARTING_STACK);
    runId += 1;
    startHand();
  } else {
    newGame();
  }
});
el.modalSecondary.addEventListener('click', () => newGame());

/* -------------------------------------------------------------- wiring up */

el.fold.addEventListener('click', () => humanAct('fold'));
el.call.addEventListener('click', () => {
  const la = game.legalActions();
  if (!la) return;
  humanAct(la.canCheck ? 'check' : 'call');
});
el.raise.addEventListener('click', () => {
  if (raising) {
    el.raisePanel.hidden = true;
    raising = false;
    document.body.classList.remove('raising');
    return;
  }
  openRaise();
});
el.raiseSlider.addEventListener('input', syncRaisePanel);
el.confirm.addEventListener('click', () => commitRaise(el.raiseSlider.value));

el.raisePanel.querySelectorAll('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const la = game.legalActions();
    if (!la) return;
    const p = game.seats[HERO];
    const potNow = game.pot;
    let target = la.minRaiseTo;
    switch (btn.dataset.preset) {
      case 'min': target = la.minRaiseTo; break;
      case 'half': target = game.currentBet + Math.round(potNow * 0.5); break;
      case 'pot': target = game.currentBet + potNow; break;
      case 'max': target = la.maxRaiseTo; break;
    }
    el.raiseSlider.value = String(Math.max(la.minRaiseTo, Math.min(target, la.maxRaiseTo)));
    syncRaisePanel();
  });
});

$('log-toggle').addEventListener('click', () => {
  const open = el.logPanel.classList.toggle('open');
  $('log-toggle').setAttribute('aria-expanded', String(open));
  el.logPanel.setAttribute('aria-hidden', String(!open));
});
$('log-close').addEventListener('click', () => {
  el.logPanel.classList.remove('open');
  $('log-toggle').setAttribute('aria-expanded', 'false');
  el.logPanel.setAttribute('aria-hidden', 'true');
});
$('restart').addEventListener('click', () => newGame());

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (el.overlay.hidden === false) {
    if (e.key === 'Enter') el.modalPrimary.click();
    return;
  }
  const k = e.key.toLowerCase();
  if (raising) {
    if (k === 'enter') { commitRaise(el.raiseSlider.value); e.preventDefault(); }
    if (k === 'escape') { el.raisePanel.hidden = true; raising = false; document.body.classList.remove('raising'); e.preventDefault(); }
    return;
  }
  if (game.handOver || game.actorIdx !== HERO) return;
  if (k === 'f') humanAct('fold');
  else if (k === 'c') {
    const la = game.legalActions();
    if (la) humanAct(la.canCheck ? 'check' : 'call');
  } else if (k === 'r') openRaise();
});

newGame();

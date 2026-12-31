import { Game, HINT_COST, LANDING_POINTS, MAX_LANDINGS, MAX_STRIKES, bonusFor, byId, dayNumber, flag, randomStart, search, shareText, startFor, waterById, type Place, type Half, type RingScore, type Save } from './game';
import { createMap } from './map';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const nameOf = (id: string) => (byId.get(id) ?? waterById.get(id))!.name;
/** For use mid-sentence: "the Philippines", but plain "Ghana". */
const inText = (id: string) => (/^(United|Philippines|Netherlands|Bahamas|Maldives|Comoros|Seychelles|Gambia|Marshall|Solomon|DR |Republic of|Central African|Dominican R)/.test(nameOf(id)) ? 'the ' : '') + nameOf(id);
const points = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
/** "6 of 55", or "3 points" while the voyage can still grow. */
const voyageTally = () => (game.maxVoyageScore === null ? points(game.voyageScore) : `${game.voyageScore} of ${game.maxVoyageScore}`);

// Set by begin(), which runs again whenever the player switches games.
let day: number | null; // null in practice
let saveKey: string | null;
let game: Game;

function open(start: string): Game {
  try {
    const saved = saveKey && localStorage.getItem(saveKey);
    if (saved) {
      const save = JSON.parse(saved) as Save;
      if (save.start === start) return Game.load(save);
    }
  } catch { /* unreadable save or storage blocked: start fresh */ }
  return new Game(start);
}
function store() {
  if (!saveKey) return;
  try { localStorage.setItem(saveKey, JSON.stringify(game.save())); } catch { /* storage blocked */ }
}

const input = $<HTMLInputElement>('guess');
const options = $('options');
const giveUp = $<HTMLButtonElement>('give-up');
let armed = 0; // timer id while the give-up button is asking for confirmation

const revealed = (id: string) => id === game.start || game.found.includes(id) || game.wrong.includes(id) || game.landings.includes(id) || (game.over && game.ringOf(id) !== undefined);
const map = createMap($<SVGSVGElement>('map'), $('tip'), (id) => (revealed(id) ? nameOf(id) : null));
const known = () => [game.start, ...game.landings, ...(game.over ? [...game.rings.keys(), ...game.voyageRings.keys()] : game.found)];
const fitAll = (animate = true) => map.fit(known(), animate);
/** Frame the half of the game the player just acted in, so a voyage doesn't shrink everything. */
const fitRegion = (id: string) => map.fit(game.regionWith(id));
$('zoom-fit').onclick = () => fitAll();

/** Start the game the address asks for: ?start=TH is practice, which never touches the daily save. */
function begin(animate = true) {
  const chosen = new URLSearchParams(location.search).get('start')?.toUpperCase();
  const custom = chosen && byId.has(chosen) && new Game(chosen).rings.size > 0 ? chosen : null;
  day = custom ? null : dayNumber(new Date());
  // "ripple" was the first name; changing the key would lose saved games.
  saveKey = day === null ? null : `ripple:${day}`;
  game = open(custom ?? startFor(day!));

  $('day').textContent = day === null ? 'Practice' : `#${day}`;
  $('today').hidden = day !== null;
  const practiceUrl = `?start=${randomStart([game.start, startFor(dayNumber(new Date()))])}`;
  for (const id of ['practice', 'again']) {
    $(id).textContent = day === null ? 'New country' : 'Practice';
    $<HTMLAnchorElement>(id).href = practiceUrl;
  }
  $('start-flag').textContent = flag(game.start);
  $('start-name').textContent = nameOf(game.start);

  clearTimeout(armed);
  armed = 0;
  say('');
  input.value = '';
  hits = [];
  drawOptions();
  render();
  fitAll(animate);
}

// Switch games in place, without a page load. Opening a link in a new tab still works.
for (const id of ['today', 'practice', 'again']) $<HTMLAnchorElement>(id).onclick = (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  history.pushState(null, '', (e.currentTarget as HTMLAnchorElement).href);
  begin();
  scrollToTop();
  // A phone would open its keyboard over the map.
  if (matchMedia('(pointer: fine)').matches) input.focus();
};
window.addEventListener('popstate', () => begin());

function render() {
  const classes = new Map<string, string>();
  for (const id of game.wrong) if (byId.has(id)) classes.set(id, 'wrong');
  if (game.over) for (const [id, ring] of [...game.rings, ...game.voyageRings]) classes.set(id, `ring${ring} missed`);
  for (const id of game.found) classes.set(id, `ring${game.ringOf(id)}`);
  for (const id of game.landings) classes.set(id, 'landing');
  classes.set(game.start, 'start-country');
  map.update(classes, game.legs.flatMap((l) => (l.to ? [[l.from, l.to] as [string, string]] : [])));

  $('score').textContent = points(game.score + game.voyageScore);
  const left = MAX_STRIKES - game.wrong.length;
  $('strikes').replaceChildren(...Array.from({ length: MAX_STRIKES }, (_, i) => {
    const s = document.createElement('i');
    s.className = i < game.wrong.length ? 'used' : '';
    s.textContent = '✕';
    s.setAttribute('aria-hidden', 'true');
    return s;
  }));
  $('strikes').setAttribute('role', 'img');
  $('strikes').setAttribute('aria-label', `${left} of ${MAX_STRIKES} strikes left`);

  $('rings').replaceChildren(heading('Home', `${game.score} of ${game.maxScore}`), ...game.ringScores().map((r) => ringBox(r, 'home')));
  renderVoyage();

  $('form').hidden = game.over;
  giveUp.hidden = game.over;
  if (!armed) giveUp.textContent = giveUpLabel();
  const sea = game.atSea;
  $('prompt').textContent = sea
    ? `Name a country on the ${sea.name} to land there`
    : game.canSail ? 'Name a bordering country, or a body of water to sail' : 'Name a country that borders one you’ve found';
  input.placeholder = sea ? `Land on the ${sea.name}` : game.canSail ? 'Country, ocean or sea' : 'Type your guess';
  $('result').hidden = !game.over;
  if (game.over) {
    const reason = game.won ? 'You found everything.' : game.gaveUp ? 'Game ended.' : 'Three strikes.';
    $('result-text').textContent = `${reason} You scored ${points(game.score + game.voyageScore)}${game.landings.length ? `: ${game.percent}% at home and ${voyageTally()} on your voyage` : `, ${game.percent}% of your home rings`}.${day === null ? '' : ' A new country arrives at midnight.'}`;
  }
}
function heading(text: string, tally: string) {
  const h = document.createElement('h2');
  h.textContent = text;
  const total = document.createElement('span');
  total.textContent = tally;
  h.append(total);
  return h;
}
function ringBox({ ring, found, total }: RingScore, half: Half) {
  const [rings, linked] = half === 'home' ? [game.rings, game.homeFound] : [game.voyageRings, game.voyageFound];
  const box = document.createElement('section');
  box.className = `ring ring${ring}`;
  const h = document.createElement('h3');
  h.textContent = `Ring ${ring}`;
  const count = document.createElement('span');
  count.textContent = found === total ? `${found}/${total}, +${bonusFor(ring)} bonus` : `${found}/${total}`;
  if (game.nextHint(half, ring)) {
    const hint = document.createElement('button');
    hint.className = 'hint';
    hint.textContent = `Hint (−${HINT_COST})`;
    hint.setAttribute('aria-label', `Hint for ${half} ring ${ring}, costs ${points(HINT_COST)}`);
    hint.onclick = () => takeHint(half, ring);
    h.append(hint);
  }
  h.append(count);
  const list = document.createElement('ul');
  const ids = game.found.filter((id) => linked.has(id) && rings.get(id) === ring);
  const missed = game.over ? [...rings].filter(([id, r]) => r === ring && !ids.includes(id)).map(([id]) => id) : [];
  for (const id of [...ids, ...missed]) {
    const li = document.createElement('li');
    const icon = document.createElement('span');
    icon.textContent = flag(id);
    icon.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = nameOf(id);
    li.append(icon, name);
    if (game.hints.includes(id)) {
      const mark = document.createElement('small');
      mark.textContent = 'hint';
      li.append(mark);
    }
    if (missed.includes(id)) { li.className = 'missed'; li.append(srOnly(' (missed)')); }
    list.append(li);
  }
  for (const id of game.openHints(half, ring)) {
    const li = document.createElement('li');
    li.className = 'letter';
    li.append(srOnly('Starts with '), `${nameOf(id)[0]}…`);
    list.append(li);
  }
  box.append(h, list);
  return box;
}

function renderVoyage() {
  const el = $('voyage');
  el.hidden = game.over && !game.landings.length;
  const parts: Element[] = [heading('Voyage', game.landings.length ? voyageTally() : '')];
  if (game.legs.length) {
    const log = document.createElement('ol');
    for (const leg of game.legs) {
      const li = document.createElement('li');
      li.textContent = `${nameOf(leg.from)} → ${nameOf(leg.water)} → ${leg.to ? `${flag(leg.to)}\u2002${nameOf(leg.to)}` : '…'}`;
      log.append(li);
    }
    parts.push(log);
  }
  if (!game.over && game.canSail && !game.atSea) {
    const hint = document.createElement('p');
    hint.textContent = game.landings.length
      ? `No country borders ${inText(game.landings.at(-1)!)}, so you can sail again.`
      : 'Name an ocean or sea that touches the start or a country you’ve found.';
    parts.push(hint);
  }
  el.replaceChildren(...parts, ...game.voyageScores().map((r) => ringBox(r, 'voyage')));
}

function takeHint(half: Half, ring: number) {
  const id = game.takeHint(half, ring);
  if (!id) return;
  say(`A country in ${half === 'home' ? '' : 'voyage '}ring ${ring} starts with ${nameOf(id)[0]}. It’s worth ${points(HINT_COST)} less.`);
  store();
  render();
  // Focusing a half-typed guess would open its suggestions over the rings.
  if (!input.value && matchMedia('(pointer: fine)').matches) input.focus();
}

const giveUpLabel = () => (game.homeDone ? 'Finish' : 'Give up');

function srOnly(text: string) {
  const s = document.createElement('span');
  s.className = 'sr';
  s.textContent = text;
  return s;
}

function say(text: string, tone: 'good' | 'bad' | '' = '') {
  $('message').textContent = text;
  $('message').className = tone;
}

const listNames = new Intl.ListFormat('en');
const snapshot = () => ({
  home: { found: game.homeFound, scores: game.ringScores() },
  voyage: { found: game.voyageFound, scores: game.voyageScores() },
});

/** Points a guess brought besides its own: countries it linked up, and rings it completed. */
function extras(id: string, before: ReturnType<typeof snapshot>): string {
  const after = snapshot();
  const text: string[] = [];
  for (const half of ['home', 'voyage'] as const) {
    const rings = half === 'home' ? game.rings : game.voyageRings;
    const origin = half === 'home' ? game.start : game.landings.at(-1);
    const linked = [...after[half].found].filter((c) => c !== id && !before[half].found.has(c));
    if (linked.length) {
      const sum = linked.reduce((s, c) => s + game.valueOf(c, rings.get(c)!), 0);
      const names = listNames.format(linked.map(inText));
      text.push(` ${names[0].toUpperCase()}${names.slice(1)} now ${linked.length === 1 ? 'connects' : 'connect'} to ${inText(origin!)} too: +${sum}.`);
    }
    for (const r of after[half].scores) {
      const was = before[half].scores.find((b) => b.ring === r.ring);
      if (r.found === r.total && was?.found !== r.total) text.push(` ${half === 'home' ? 'Ring' : 'Voyage ring'} ${r.ring} is complete: +${bonusFor(r.ring)}.`);
    }
  }
  return text.join('');
}

function describe(place: Place): [string, ('good' | 'bad' | '')?] {
  const { id, name } = place;
  const before = snapshot();
  const isWater = waterById.has(id);
  switch (game.guess(id)) {
    case 'correct': {
      const home = game.homeFound.has(id) ? game.valueOf(id, game.rings.get(id)!) : null;
      const away = game.voyageFound.has(id) ? game.valueOf(id, game.voyageRings.get(id)!) : null;
      const gained = home !== null && away !== null ? `+${home} at home and +${away} on your voyage` : `+${home ?? away}`;
      const hinted = game.hints.includes(id) ? ' with a hint' : '';
      const more = game.homeDone && game.canSail && !game.over ? ' You can still sail.' : '';
      return [`${name}: ${gained}${hinted}.${extras(id, before)}${more}`, 'good'];
    }
    case 'sailed':
      return [`You’re on the ${name}. Where will you land?`, 'good'];
    case 'landed':
      if (game.voyageRings.size) return [`You landed in ${inText(id)}: +${LANDING_POINTS}.${extras(id, before)} Now find its neighbors.`, 'good'];
      return [`You landed in ${inText(id)}: +${LANDING_POINTS}. ${game.canSail ? 'No country borders it, so you can sail again.' : `That was landing ${MAX_LANDINGS} of ${MAX_LANDINGS}.`}`, 'good'];
    case 'strike': {
      const left = MAX_STRIKES - game.wrong.length;
      const why = isWater ? `The ${name} doesn’t touch any country you’ve found.`
        : game.atSea ? `${name} isn’t on the ${game.atSea.name}, or in your rings.`
        : `${name} isn’t in your rings.`;
      return [`${why} ${left} ${left === 1 ? 'strike' : 'strikes'} left.`, 'bad'];
    }
    case 'not-connected':
      return [game.atSea ? `${name} is in your home rings, so you can’t land there. No strike.`
        : game.voyageRings.size && game.rings.has(id) ? `${name} is in your home rings, but you haven’t connected it to ${inText(game.start)} yet. No strike.`
        : `${name} is in range, but you haven’t connected to it yet. No strike.`];
    case 'no-voyage':
      return ['You’ve already made today’s voyage. No strike.'];
    case 'repeat':
      return [id === game.start ? `${name} is the start.` : id === game.atSea?.id ? `You’re already on the ${name}.` : `You’ve already named ${name}.`];
  }
}

function scrollToTop() {
  // On phones the page scrolls, on wide screens the panel does.
  window.scrollTo({ top: 0 });
  document.querySelector('.panel')!.scrollTo({ top: 0 });
}
function showEnd() {
  fitAll();
  scrollToTop();
}

function submit(place: Place) {
  const [text, tone] = describe(place);
  say(game.over ? '' : text, tone);
  input.value = '';
  showOptions();
  store();
  render();
  if (game.over) showEnd();
  else if (tone === 'good') {
    if (game.atSea?.id === place.id) fitAll();
    else fitRegion(place.id);
  }
}

// --- guess box -------------------------------------------------------------
let hits: ReturnType<typeof search> = [];
let active = -1;

function showOptions() {
  hits = search(input.value);
  active = -1;
  drawOptions();
}
function drawOptions() {
  options.replaceChildren(...hits.map(({ place }, i) => {
    const li = document.createElement('li');
    li.id = `option-${i}`;
    li.role = 'option';
    li.textContent = waterById.has(place.id) ? `🌊 ${place.name}` : place.name;
    li.setAttribute('aria-selected', String(i === active));
    li.onclick = () => { submit(place); input.focus(); };
    return li;
  }));
  options.hidden = hits.length === 0;
  input.setAttribute('aria-expanded', String(hits.length > 0));
  if (active >= 0) input.setAttribute('aria-activedescendant', `option-${active}`);
  else input.removeAttribute('aria-activedescendant');
  if (active >= 0) options.children[active].scrollIntoView({ block: 'nearest' });
  else options.scrollTop = 0;
}
input.oninput = () => { say(''); showOptions(); };
input.onfocus = showOptions;
const closeOptions = () => { hits = []; active = -1; drawOptions(); };
// iPhones can take focus from the box before a tap on the list counts as a click,
// so losing focus must not close the list while it's being touched.
let touchingOptions = false;
options.onmousedown = (e) => e.preventDefault(); // keep focus in the input
document.addEventListener('pointerdown', (e) => {
  touchingOptions = options.contains(e.target as Node);
  if (!touchingOptions && e.target !== input) closeOptions();
});
input.onblur = () => { if (!touchingOptions) closeOptions(); };
input.onkeydown = (e) => {
  touchingOptions = false;
  if (e.key === 'Escape') { closeOptions(); return; }
  if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !hits.length) return;
  e.preventDefault();
  active = e.key === 'ArrowDown' ? (active + 1) % hits.length : (active <= 0 ? hits.length : active) - 1;
  drawOptions();
};
$<HTMLFormElement>('form').onsubmit = (e) => {
  e.preventDefault();
  const matches = search(input.value);
  const pick = hits[active] ?? matches.find((m) => m.exact) ?? (matches.length === 1 ? matches[0] : undefined);
  if (pick) submit(pick.place);
  else if (matches.length) {
    // A half-typed name could cost a strike, so ask for a second Enter.
    hits = matches;
    active = 0;
    drawOptions();
  } else if (input.value.trim()) say('No country or water by that name. Check the spelling.');
  input.focus();
};

giveUp.onclick = () => {
  if (!armed) {
    giveUp.textContent = 'End the game and show answers?';
    armed = window.setTimeout(() => { armed = 0; giveUp.textContent = giveUpLabel(); }, 4000);
    return;
  }
  clearTimeout(armed);
  armed = 0;
  game.gaveUp = true;
  say('');
  store();
  render();
  showEnd();
};

$('share').onclick = async () => {
  const text = shareText(game, day);
  try {
    await navigator.clipboard.writeText(text);
    $('share').textContent = 'Copied';
    setTimeout(() => { $('share').textContent = 'Copy result'; }, 2000);
  } catch { say(text); }
};

// The on-screen keyboard shrinks only the visual viewport, so CSS can't see it.
const view = window.visualViewport;
const trackView = () => {
  if (view && view.scale === 1) document.documentElement.style.setProperty('--view', `${view.height}px`);
};
view?.addEventListener('resize', trackView);
trackView();

begin(false);
let mapSize = '';
new ResizeObserver(([{ contentRect: { width, height } }]) => {
  const size = `${width}x${height}`;
  if (mapSize && size !== mapSize) fitAll(false);
  mapSize = size;
}).observe($('map'));

import data from './data/game.json';

export interface Place { id: string; name: string; aliases: string[] }
export interface Water extends Place { countries: string[] }
/** One sea crossing. `to` is missing until the player lands. */
export interface Leg { water: string; from: string; to?: string }
export type Outcome = 'correct' | 'strike' | 'not-connected' | 'repeat' | 'sailed' | 'landed' | 'no-voyage';
export interface Save { start: string; found: string[]; wrong: string[]; gaveUp: boolean; legs?: Leg[]; hints?: string[] }

export const HOME_RINGS = 3;
export const VOYAGE_RINGS = 2;
export const MAX_STRIKES = 3;
export const MAX_LANDINGS = 3;
export const LANDING_POINTS = 3;
export const HINT_COST = 1; // taken off a hinted country's points when it's found
const FIRST_DAY = Date.UTC(2026, 11, 29);
const RING_BONUS = 5; // times the ring number

export const countries: Place[] = data.countries;
export const waters: Water[] = data.waters;
export const byId = new Map(countries.map((c) => [c.id, c]));
export const waterById = new Map(waters.map((w) => [w.id, w]));
export const borders: Record<string, string[]> = data.borders;
export const schedule: string[] = data.schedule;

/** 1 on launch day, changing at the player's local midnight. */
export function dayNumber(now: Date): number {
  return Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - FIRST_DAY) / 86_400_000) + 1;
}

export function startFor(day: number): string {
  const n = schedule.length;
  return schedule[(((day - 1) % n) + n) % n];
}

/** A random start for practice, never one of `avoid`. */
export function randomStart(avoid: string[], random = Math.random): string {
  const pool = schedule.filter((id) => !avoid.includes(id));
  return pool[Math.floor(random() * pool.length)];
}

/** Every country within `depth` borders of the start, mapped to its ring. Paths never cross `blocked`. */
export function ringsFrom(start: string, depth = HOME_RINGS, blocked: ReadonlySet<string> = new Set()): Map<string, number> {
  const rings = new Map<string, number>();
  let edge = [start];
  for (let ring = 1; ring <= depth; ring++) {
    const next: string[] = [];
    for (const id of edge) for (const n of borders[id]) {
      if (n !== start && !rings.has(n) && !blocked.has(n)) { rings.set(n, ring); next.push(n); }
    }
    edge = next;
  }
  return rings;
}

export type Half = 'home' | 'voyage';
/** `hinted` counts the found countries that took a hint. */
export interface RingScore { ring: number; found: number; total: number; hinted: number }

/**
 * Home: three rings around the start. Voyage: name a water touching the start
 * or a found country, then land in a country on it outside the home rings,
 * which opens two rings there. A landing that no country borders (an island,
 * say) lets the player sail again, up to MAX_LANDINGS.
 * The two sets of rings can overlap, but each fills only from its own starting
 * point: a found country counts in a set once found countries link it to that
 * set's start, so it can count in both.
 */
export class Game {
  readonly rings: Map<string, number>;
  voyageRings = new Map<string, number>();
  readonly found: string[] = [];
  readonly wrong: string[] = [];
  readonly legs: Leg[] = [];
  readonly hints: string[] = [];
  gaveUp = false;

  constructor(readonly start: string) { this.rings = ringsFrom(start); }

  static load(save: Save): Game {
    const game = new Game(save.start);
    game.found.push(...save.found);
    game.wrong.push(...save.wrong);
    game.legs.push(...(save.legs ?? []));
    game.hints.push(...(save.hints ?? []));
    game.gaveUp = save.gaveUp;
    const landing = game.landings.at(-1);
    if (landing) game.openVoyageRings(landing);
    // Older saves may hold countries that no longer link to either start; let them be named again.
    const linked = new Set([...game.homeFound, ...game.voyageFound]);
    game.found.splice(0, Infinity, ...game.found.filter((id) => linked.has(id)));
    return game;
  }

  save(): Save {
    return { start: this.start, found: this.found, wrong: this.wrong, gaveUp: this.gaveUp, legs: this.legs, hints: this.hints };
  }

  get landings(): string[] { return this.legs.flatMap((l) => l.to ?? []); }
  /** The water the player is on, if they haven't landed yet. */
  get atSea(): Water | null {
    const last = this.legs.at(-1);
    return last && !last.to ? waterById.get(last.water)! : null;
  }
  get canSail() { return this.voyageRings.size === 0 && this.landings.length < MAX_LANDINGS; }
  get homeDone() { return this.homeFound.size === this.rings.size; }
  get voyageDone() { return !this.canSail && this.voyageFound.size === this.voyageRings.size; }
  get won() { return this.homeDone && this.voyageDone; }
  get over() { return this.won || this.gaveUp || this.wrong.length >= MAX_STRIKES; }

  /** Found countries linked to the start. */
  get homeFound() { return this.linked(this.start, this.rings); }
  /** Found countries linked to the latest landing. */
  get voyageFound() { return this.linked(this.landings.at(-1), this.voyageRings); }
  private linked(from: string | undefined, rings: Map<string, number>): Set<string> {
    const seen = new Set<string>();
    const queue = from ? [from] : [];
    for (const at of queue) for (const n of borders[at]) {
      if (rings.has(n) && this.found.includes(n) && !seen.has(n)) { seen.add(n); queue.push(n); }
    }
    return seen;
  }

  /** Countries in this ring that could be named right now. */
  private reachable(half: Half, ring: number): string[] {
    if (this.over) return [];
    const [rings, linked, origin] = half === 'home'
      ? [this.rings, this.homeFound, this.start] as const
      : [this.voyageRings, this.voyageFound, this.landings.at(-1)] as const;
    return [...rings.keys()].filter((id) => rings.get(id) === ring && !this.found.includes(id)
      && borders[id].some((n) => n === origin || linked.has(n)));
  }
  /** The country a hint in this ring would give away. */
  nextHint(half: Half, ring: number) { return this.reachable(half, ring).find((id) => !this.hints.includes(id)); }
  /** Hints taken in this ring that are still to be solved. */
  openHints(half: Half, ring: number) { return this.reachable(half, ring).filter((id) => this.hints.includes(id)); }
  takeHint(half: Half, ring: number): string | undefined {
    const id = this.nextHint(half, ring);
    if (id) this.hints.push(id);
    return id;
  }
  /** What a country in this ring is worth. */
  valueOf(id: string, ring: number) { return ring - (this.hints.includes(id) ? HINT_COST : 0); }

  /** The ring to color a country by: where it counts, home first. */
  ringOf(id: string) {
    return this.voyageFound.has(id) && !this.homeFound.has(id) ? this.voyageRings.get(id) : this.rings.get(id) ?? this.voyageRings.get(id);
  }

  private openVoyageRings(landing: string) {
    this.voyageRings = ringsFrom(landing, VOYAGE_RINGS, new Set(this.landings));
  }
  private strike(id: string): Outcome {
    if (this.wrong.includes(id)) return 'repeat';
    this.wrong.push(id);
    return 'strike';
  }

  guess(id: string): Outcome {
    if (this.over) throw new Error('The game is over');
    return waterById.has(id) ? this.guessWater(waterById.get(id)!) : this.guessCountry(id);
  }

  private guessWater(water: Water): Outcome {
    if (!this.canSail) return 'no-voyage';
    if (this.atSea?.id === water.id) return 'repeat';
    // Latest landing first, so a second hop is drawn from the island.
    const from = [...this.landings.toReversed(), this.start, ...this.found].find((c) => water.countries.includes(c));
    if (!from) return this.strike(water.id);
    if (this.atSea) this.legs.pop(); // changing course before landing is free
    this.legs.push({ water: water.id, from });
    return 'sailed';
  }

  private guessCountry(id: string): Outcome {
    if (id === this.start || this.found.includes(id) || this.landings.includes(id)) return 'repeat';
    if (this.ringOf(id)) {
      this.found.push(id);
      if (this.homeFound.has(id) || this.voyageFound.has(id)) return 'correct';
      this.found.pop();
      return 'not-connected';
    }
    if (!this.atSea?.countries.includes(id)) return this.strike(id);
    this.legs.at(-1)!.to = id;
    this.openVoyageRings(id);
    return 'landed';
  }

  private scores(rings: Map<string, number>, found: Set<string>, depth: number): RingScore[] {
    return Array.from({ length: depth }, (_, i) => {
      const ids = [...rings].filter(([, r]) => r === i + 1).map(([id]) => id);
      return { ring: i + 1, found: ids.filter((id) => found.has(id)).length, total: ids.length, hinted: ids.filter((id) => found.has(id) && this.hints.includes(id)).length };
    });
  }
  ringScores() { return this.scores(this.rings, this.homeFound, HOME_RINGS); }
  voyageScores() { return this.scores(this.voyageRings, this.voyageFound, VOYAGE_RINGS).filter((r) => r.total); }

  get score() { return this.ringScores().reduce((s, r) => s + pointsFor(r), 0); }
  get maxScore() { return this.ringScores().reduce((s, r) => s + maxPointsFor(r), 0); }
  get voyageScore() {
    return this.landings.length * LANDING_POINTS + this.voyageScores().reduce((s, r) => s + pointsFor(r), 0);
  }
  /** The most this voyage can score, or null while the player can still sail on and raise it. */
  get maxVoyageScore() {
    if (this.canSail) return null;
    return this.landings.length * LANDING_POINTS + this.voyageScores().reduce((s, r) => s + maxPointsFor(r), 0);
  }
  /** Home rings only. Rounded down, so 100% always means everything was found. */
  get percent() { return Math.floor((100 * this.score) / this.maxScore); }

  /** Everything found in the same half of the game as this country, for framing the map. */
  regionWith(id: string): string[] {
    const home = this.homeFound;
    return home.has(id) ? [this.start, ...home] : [...this.landings, ...this.voyageFound];
  }
}

export const bonusFor = (ring: number) => ring * RING_BONUS;
const pointsFor = ({ ring, total, found, hinted }: RingScore) => found * ring - hinted * HINT_COST + (total && found === total ? bonusFor(ring) : 0);
const maxPointsFor = (r: RingScore) => pointsFor({ ...r, found: r.total, hinted: 0 });

export const flag = (id: string) => String.fromCodePoint(...[...id].map((c) => 0x1f1a5 + c.charCodeAt(0)));

export function shareText(game: Game, day: number | null): string {
  const rows = (list: RingScore[]) => list.map((r) => `${'①②③'[r.ring - 1]} ${r.found}/${r.total}${r.found === r.total ? ' ⭐' : ''}`).join('  ');
  const sailed = game.landings.length > 0;
  return [
    `Borders${day === null ? '' : ` #${day}`} ${flag(game.start)} ${game.percent}%${sailed ? ` + ${game.voyageScore} 🌊` : ''}`,
    rows(game.ringScores()),
    ...(sailed ? [`⛵ ${game.landings.map(flag).join(' ')}  ${rows(game.voyageScores())}`.trim()] : []),
    ...(game.wrong.length || game.hints.length ? ['❌'.repeat(game.wrong.length) + '💡'.repeat(game.hints.length)] : []),
  ].join('\n');
}

// --- name search ---------------------------------------------------------
export const normalize = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^st /, 'saint ');

const index = [...countries, ...waters].map((place) => ({ place, keys: [place.name, ...place.aliases].map(normalize) }));

/** Matches in order: exact, start of name, start of a later word. */
export function search(text: string): { place: Place; exact: boolean }[] {
  const q = normalize(text);
  if (!q) return [];
  const hits: { place: Place; rank: number }[] = [];
  for (const { place, keys } of index) {
    const rank = Math.min(...keys.map((k) => (k === q ? 0 : k.startsWith(q) ? 1 : k.includes(` ${q}`) ? 2 : 3)));
    if (rank < 3) hits.push({ place, rank });
  }
  return hits.sort((a, b) => a.rank - b.rank).map(({ place, rank }) => ({ place, exact: rank === 0 }));
}

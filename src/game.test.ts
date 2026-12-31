import { describe, expect, it } from 'vitest';
import { Game, borders, byId, countries, dayNumber, flag, randomStart, ringsFrom, schedule, search, shareText, startFor, waterById, waters } from './game';

const namesInRing = (start: string, ring: number) =>
  [...ringsFrom(start)].filter(([, r]) => r === ring).map(([id]) => id).sort();

describe('data', () => {
  it('has 198 countries with unique ids', () => {
    expect(countries).toHaveLength(198);
    expect(byId.size).toBe(198);
  });
  it('has two-way borders between known countries', () => {
    for (const [a, list] of Object.entries(borders)) for (const b of list) expect(borders[b], `${a}-${b}`).toContain(a);
  });
  it('matches well-known border counts', () => {
    const counts = { CN: 14, RU: 14, BR: 9, DE: 9, CD: 9, FR: 8, ZM: 8, TZ: 8, ZA: 6, US: 2, PT: 1, JP: 0, SO: 3 };
    for (const [id, n] of Object.entries(counts)) expect(borders[id], id).toHaveLength(n);
  });
  it('schedules only sensible starts, without repeats', () => {
    expect(new Set(schedule).size).toBe(schedule.length);
    for (const id of schedule) {
      expect(borders[id].length).toBeGreaterThanOrEqual(3);
      expect(ringsFrom(id).size).toBeGreaterThanOrEqual(15);
      expect(ringsFrom(id).size).toBeLessThanOrEqual(35);
    }
  });
});

describe('rings', () => {
  it('follow the shortest path from Portugal', () => {
    expect(namesInRing('PT', 1)).toEqual(['ES']);
    expect(namesInRing('PT', 2)).toEqual(['AD', 'FR', 'MA']);
    expect(namesInRing('PT', 3)).toEqual(['BE', 'CH', 'DE', 'DZ', 'EH', 'IT', 'LU', 'MC']);
  });
});

describe('guessing', () => {
  it('handles each outcome', () => {
    const g = new Game('PT');
    expect(g.guess('FR')).toBe('not-connected');
    expect(g.guess('ES')).toBe('correct');
    expect(g.guess('ES')).toBe('repeat');
    expect(g.guess('PT')).toBe('repeat');
    expect(g.guess('FR')).toBe('correct');
    expect(g.guess('JP')).toBe('strike');
    expect(g.guess('JP')).toBe('repeat');
    expect(g.wrong).toEqual(['JP']);
    expect(g.score).toBe(1 + 5 + 2);
  });
  it('ends on the third strike', () => {
    const g = new Game('PT');
    ['JP', 'BR', 'AU'].forEach((id) => g.guess(id));
    expect(g.over).toBe(true);
    expect(g.won).toBe(false);
    expect(() => g.guess('ES')).toThrow();
  });
  it('reaches exactly 100% and survives a save', () => {
    const g = new Game('PT');
    g.guess('JP');
    for (const id of g.rings.keys()) expect(g.guess(id)).toBe('correct');
    expect(g.homeDone).toBe(true);
    expect(g.over).toBe(false); // the voyage is still available
    expect(g.percent).toBe(100);
    const loaded = Game.load(JSON.parse(JSON.stringify(g.save())));
    expect([loaded.score, loaded.wrong, loaded.homeDone]).toEqual([g.score, ['JP'], true]);
  });
});

describe('days', () => {
  it('counts local calendar days', () => {
    expect(dayNumber(new Date(2026, 11, 29, 0, 1))).toBe(1);
    expect(dayNumber(new Date(2026, 11, 29, 23, 59))).toBe(1);
    expect(dayNumber(new Date(2027, 6, 1))).toBe(185);
    expect(startFor(schedule.length + 1)).toBe(startFor(1));
  });
});

describe('practice', () => {
  it('picks any scheduled start except the ones to avoid', () => {
    const avoid = [schedule[0], schedule[5]];
    const n = schedule.length - avoid.length;
    const picks = Array.from({ length: n }, (_, i) => randomStart(avoid, () => (i + 0.5) / n));
    expect(new Set(picks).size).toBe(n);
    for (const id of avoid) expect(picks).not.toContain(id);
  });
});

describe('search and sharing', () => {
  it('finds names, aliases and accents', () => {
    expect(search('niger')[0]).toMatchObject({ place: { id: 'NE' }, exact: true });
    expect(search('ivory coast')[0]).toMatchObject({ place: { id: 'CI' }, exact: true });
    expect(search('cote d')[0].place.id).toBe('CI');
    expect(search('st lucia')[0]).toMatchObject({ place: { id: 'LC' }, exact: true });
    expect(search('congo').map((h) => h.place.id).sort()).toEqual(['CD', 'CG']);
    expect(search('  ')).toEqual([]);
    expect(search('china')[0]).toMatchObject({ place: { id: 'CN' }, exact: true });
    expect(search('japan')[0]).toMatchObject({ place: { id: 'JP' }, exact: true });
    expect(search('mexico')[0].place.id).toBe('MX');
    expect(search('atlantic')[0]).toMatchObject({ place: { id: 'atlantic' }, exact: true });
    expect(search('persian gulf')[0]).toMatchObject({ exact: true });
  });
  it('shares without naming countries', () => {
    const g = new Game('PT');
    g.guess('ES'); g.guess('JP');
    expect(flag('PT')).toBe('🇵🇹');
    expect(shareText(g, 12)).toBe('Borders #12 🇵🇹 9%\n① 1/1 ⭐  ② 0/3  ③ 0/8\n❌');
  });
});

describe('hints', () => {
  it('give away a country that can be named now, for a point less', () => {
    const g = new Game('PT');
    expect(g.nextHint('home', 2)).toBeUndefined(); // nothing in ring 2 is reachable yet
    expect(g.takeHint('home', 1)).toBe('ES');
    expect(g.nextHint('home', 1)).toBeUndefined();
    expect(g.score).toBe(0); // free until it's found
    g.guess('ES');
    expect(g.score).toBe(1 - 1 + 5);
    const id = g.takeHint('home', 2)!;
    expect(['AD', 'FR', 'MA']).toContain(id);
    expect(g.takeHint('home', 2)).not.toBe(id);
    g.guess(id);
    expect(g.score).toBe(5 + 2 - 1);
    expect(g.maxScore).toBe(new Game('PT').maxScore);
    expect(Game.load(JSON.parse(JSON.stringify(g.save()))).score).toBe(g.score);
    expect(shareText(g, 1)).toContain('💡💡💡');
  });
  it('work on a voyage and lower the points in both halves', () => {
    const g = new Game('GR');
    expect(g.nextHint('voyage', 1)).toBeUndefined();
    g.guess('mediterranean'); g.guess('EG');
    while (g.takeHint('voyage', 1));
    expect(g.hints.toSorted()).toEqual(['IL', 'LY', 'PS', 'SD']);
    expect(g.openHints('voyage', 1)).toHaveLength(4);
    expect(g.openHints('home', 3)).toEqual([]); // Israel is there too, but can't be reached yet
    for (const id of ['IL', 'TR', 'SY']) g.guess(id);
    expect([g.score, g.voyageScore]).toEqual([1 + 2 + (3 - 1), 3 + (1 - 1) + 2]);
  });
  it('can carry a player through the whole game', () => {
    const g = new Game('GH');
    for (let ring = 1; ring <= 3; ring++) for (let id = g.takeHint('home', ring); id; id = g.takeHint('home', ring)) expect(g.guess(id)).toBe('correct');
    expect(g.homeDone).toBe(true);
    expect(g.percent).toBeLessThan(100);
  });
});

describe('waters', () => {
  it('are shared by known countries', () => {
    expect(new Set([...waters, ...countries].map((p) => p.id)).size).toBe(waters.length + countries.length);
    for (const w of waters) {
      expect(w.countries.length, w.name).toBeGreaterThan(1);
      for (const c of w.countries) expect(byId.has(c), `${w.name}: ${c}`).toBe(true);
    }
  });
  it('count open seas as part of their ocean, but not enclosed ones', () => {
    expect(waterById.get('pacific')!.countries).toEqual(expect.arrayContaining(['VN', 'TH', 'CN']));
    expect(waterById.get('atlantic')!.countries).not.toContain('EG');
    expect(waterById.get('indian')!.countries).not.toContain('IQ');
  });
  it('reach every country with no land borders', () => {
    for (const c of countries) if (!borders[c.id].length) expect(waters.some((w) => w.countries.includes(c.id)), c.name).toBe(true);
  });
  it('give every scheduled start somewhere to land', () => {
    for (const start of schedule) {
      const g = new Game(start);
      const home = [start, ...g.rings.keys()];
      const ok = waters.some((w) => w.countries.some((c) => home.includes(c)) && w.countries.some((c) => !home.includes(c)));
      expect(ok, start).toBe(true);
    }
  });
});

describe('voyage', () => {
  it('sails, lands and opens two new rings', () => {
    const g = new Game('GH');
    expect(g.guess('atlantic')).toBe('sailed');
    expect(g.legs).toEqual([{ water: 'atlantic', from: 'GH' }]);
    expect(g.guess('BR')).toBe('landed');
    expect(g.canSail).toBe(false);
    expect(g.guess('caribbean')).toBe('no-voyage');
    expect(g.guess('CL')).toBe('not-connected');
    expect(g.guess('AR')).toBe('correct');
    expect(g.guess('CL')).toBe('correct');
    expect(g.voyageScore).toBe(3 + 1 + 2);
    expect(g.score).toBe(0);
    expect(g.guess('BF')).toBe('correct'); // home rings stay open
    expect(shareText(g, 1)).toBe('Borders #1 🇬🇭 1% + 6 🌊\n① 1/3  ② 0/5  ③ 0/8\n⛵ 🇧🇷  ① 1/9  ② 1/3');
  });
  it('strikes for waters out of reach, until a found country touches them', () => {
    const g = new Game('GH');
    expect(g.guess('mediterranean')).toBe('strike');
    expect(g.guess('mediterranean')).toBe('repeat');
    for (const id of ['BF', 'ML', 'DZ']) g.guess(id);
    expect(g.guess('mediterranean')).toBe('sailed');
    expect(g.legs[0].from).toBe('DZ');
    expect(g.wrong).toEqual(['mediterranean']);
  });
  it('lets a country struck earlier become a landing', () => {
    const g = new Game('GH');
    expect(g.guess('BR')).toBe('strike');
    g.guess('atlantic');
    expect(g.guess('JP')).toBe('strike');
    expect(g.guess('BR')).toBe('landed');
  });
  it('allows changing course, and never lands inside the home rings', () => {
    const g = new Game('GH');
    g.guess('atlantic');
    expect(g.guess('gulf-of-guinea')).toBe('sailed');
    expect(g.legs).toHaveLength(1);
    expect(g.guess('NG')).toBe('not-connected');
    expect(g.guess('BR')).toBe('strike');
    expect(g.guess('CM')).toBe('landed');
  });
  it('counts a country where it was reached, and at home once linked there too', () => {
    const g = new Game('GR');
    g.guess('mediterranean'); g.guess('EG');
    expect(g.voyageScores()[0].total).toBe(4);
    expect(g.maxVoyageScore).toBe(3 + 4 * 1 + 5 + 11 * 2 + 10);
    expect(g.guess('IL')).toBe('correct');
    expect([g.score, g.voyageScore]).toEqual([0, 3 + 1]);
    expect(g.ringOf('IL')).toBe(1);
    expect(g.guess('JO')).toBe('correct');
    expect(g.guess('IQ')).toBe('not-connected'); // borders Jordan, but only counts at home
    expect(g.found).not.toContain('IQ');
    g.guess('TR');
    expect(g.score).toBe(1);
    g.guess('SY'); // home ring 2 and voyage ring 2, and links Israel and Jordan to Greece
    expect([g.score, g.voyageScore]).toEqual([1 + 2 + 3 + 3, 3 + 1 + 2 + 2]);
    expect(g.ringOf('IL')).toBe(3);
    const loaded = Game.load(JSON.parse(JSON.stringify(g.save())));
    expect([loaded.score, loaded.voyageScore]).toEqual([g.score, g.voyageScore]);
  });
  it('lets go of countries in older saves that link to neither start', () => {
    const g = Game.load({ start: 'GR', found: ['IL', 'IQ'], wrong: [], gaveUp: false, legs: [{ water: 'mediterranean', from: 'GR', to: 'EG' }] });
    expect(g.found).toEqual(['IL']);
  });
  it('can always be completed, wherever the two sets of rings overlap', () => {
    for (const start of schedule) for (const water of waters) {
      const probe = new Game(start);
      if (!water.countries.includes(start)) continue;
      for (const to of water.countries) {
        if (to === start || probe.rings.has(to) || !borders[to].length) continue;
        const g = new Game(start);
        g.guess(water.id); g.guess(to);
        for (const id of [...g.voyageRings.keys(), ...g.rings.keys()]) if (!g.over && !g.found.includes(id)) expect(g.guess(id), `${start} ${to} ${id}`).toBe('correct');
        expect(g.won && g.percent === 100 && g.voyageScore === g.maxVoyageScore, `${start} ${to}`).toBe(true);
      }
    }
  });
  it('hops on from islands, up to three landings', () => {
    const g = new Game('GH');
    g.guess('atlantic');
    expect(g.guess('CU')).toBe('landed');
    expect(g.canSail).toBe(true);
    expect(g.maxVoyageScore).toBeNull();
    expect(g.guess('caribbean')).toBe('sailed');
    expect(g.legs[1].from).toBe('CU');
    g.guess('JM');
    g.guess('caribbean');
    expect(g.guess('BB')).toBe('landed');
    expect(g.canSail).toBe(false);
    expect(g.voyageScore).toBe(9);
  });
  it('ends once both halves are complete, and survives saving at any point', () => {
    let g = new Game('GH');
    const reload = () => { g = Game.load(JSON.parse(JSON.stringify(g.save()))); };
    g.guess('atlantic'); reload();
    expect(g.atSea?.id).toBe('atlantic');
    g.guess('PT'); reload();
    for (const id of [...g.voyageRings.keys(), ...g.rings.keys()]) { expect(g.over).toBe(false); expect(g.guess(id)).toBe('correct'); reload(); }
    expect(g.won).toBe(true);
    expect(g.percent).toBe(100);
  });
  it('loads saves from before voyages existed', () => {
    const g = Game.load({ start: 'GH', found: ['BF'], wrong: ['JP'], gaveUp: false });
    expect([g.score, g.canSail]).toEqual([1, true]);
  });
});

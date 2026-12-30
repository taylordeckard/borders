import { describe, expect, it } from 'vitest';
import { geoArea } from 'd3-geo';
import { capAround, distance, extentFrom, mainlandCaps, mainlands, roughShapes, shapes } from './globe';
import { countries } from './game';

const degrees = (radians: number) => (radians * 180) / Math.PI;

describe('globe', () => {
  it('has every country except Tuvalu', () => {
    expect(countries.filter((c) => !mainlands.has(c.id)).map((c) => c.id)).toEqual(['TV']);
  });
  it('finds the middle of points, also across the date line and over a pole', () => {
    const line = capAround([[170, 0], [-170, 0]]);
    expect(Math.abs(line.center[0])).toBeCloseTo(180, 0);
    expect(degrees(line.radius)).toBeCloseTo(10, 0);
    expect(capAround([[0, 80], [90, 80], [180, 80], [-90, 80]]).center[1]).toBeGreaterThan(89);
  });
  it('centers countries where they are', () => {
    expect(degrees(distance(mainlandCaps.get('GH')!.center, [-1, 8]))).toBeLessThan(1);
    expect(degrees(distance(mainlandCaps.get('FJ')!.center, [178, -18]))).toBeLessThan(2);
    expect(degrees(mainlandCaps.get('VA')!.radius)).toBeLessThan(0.1);
  });
  it('measures width and height as seen from above', () => {
    const [w, h] = extentFrom([20, 0], [[50, 0], [-10, 0], [20, 10]]);
    expect(w).toBeCloseTo(0.5);
    expect(h).toBeCloseTo(Math.sin(Math.PI / 18));
  });
  it('keeps rough shapes close to the exact ones', () => {
    shapes.forEach((s, i) => expect(Math.abs(geoArea(s) - geoArea(roughShapes[i])), String(s.id)).toBeLessThan(0.02));
  });
});

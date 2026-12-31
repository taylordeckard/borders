import { geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import { select } from 'd3-selection';
import { capAround, caps, distance, extentFrom, mainlandCaps, mainlands, roughShapes, shapes, type LonLat } from './globe';

const RAD = Math.PI / 180;
const MARKER_BELOW = 9; // countries smaller than this on screen also get a dot
const MAX_ZOOM = 45;
const MAX_FIT = 10; // how close fit() may go by itself
const EXACT_FROM = 2500; // globe radius in pixels from which so little is in view that it can always be drawn exactly
const DRAG_FROM = 4; // pixels a pointer may wobble and still be a tap

export interface MapView { update(classes: Map<string, string>, routes: [string, string][]): void; fit(ids: string[], animate?: boolean): void }

/** A globe that turns without end in every direction. North is up unless the player rolls it over a pole. */
export function createMap(svgEl: SVGSVGElement, tip: HTMLElement, label: (id: string) => string | null): MapView {
  const projection = geoOrthographic().clipAngle(90);
  const path = geoPath(projection).digits(1);
  const svg = select(svgEl);
  const ball = svg.append('circle').attr('class', 'sea');
  const grid = svg.append('path').attr('class', 'grid');
  const land = svg.append('g').selectAll('path').data(shapes).join('path')
    .attr('class', (d) => (d.id ? 'land' : 'land territory')).attr('data-id', (d) => (d.id ? String(d.id) : null));
  const routeLayer = svg.append('g');
  const dots = svg.append('g');
  const graticule = geoGraticule10();

  let lon = 0, lat = 0, k = 1; // the point facing the player, and the zoom
  let width = 1, height = 1;
  let classes = new Map<string, string>();
  let routes: [string, string][] = [];
  const radius = () => k * 0.47 * Math.min(width, height);

  function draw(moving: boolean) {
    ({ width, height } = svgEl.getBoundingClientRect());
    if (!width || !height) return;
    const r = radius();
    const rough = moving && r < EXACT_FROM;
    projection.rotate([-lon, -lat]).scale(r).translate([width / 2, height / 2])
      .clipExtent([[-10, -10], [width + 10, height + 10]]).precision(rough ? 0 : 0.7);
    ball.attr('cx', width / 2).attr('cy', height / 2).attr('r', r);
    grid.attr('d', path(graticule));
    const facing = projection.invert!([width / 2, height / 2]) as LonLat;
    const view = Math.asin(Math.min(1, Math.hypot(width, height) / 2 / r));
    land.attr('d', (d, i) => (distance(facing, caps[i].center) < view + caps[i].radius ? path(rough ? roughShapes[i] : d) : null));
    routeLayer.selectAll('path').data(routes).join('path').attr('class', 'route')
      .attr('d', ([a, b]) => path({ type: 'LineString', coordinates: [mainlandCaps.get(a)!.center, mainlandCaps.get(b)!.center] }));
    const small = [...classes.keys()].filter((id) => {
      const cap = mainlandCaps.get(id); // Tuvalu isn't on the map
      return cap && 2 * cap.radius * r < MARKER_BELOW && distance(facing, cap.center) < Math.PI / 2;
    });
    const at = (id: string) => projection(mainlandCaps.get(id)!.center)!;
    dots.selectAll<SVGCircleElement, string>('circle').data(small, (id) => id).join('circle')
      .attr('class', (id) => `dot ${classes.get(id)}`).attr('data-id', (id) => id)
      .attr('cx', (id) => at(id)[0]).attr('cy', (id) => at(id)[1]).attr('r', 4.5);
  }

  // --- moving ---------------------------------------------------------------
  let frame = 0; // the next redraw or animation step
  let settle = 0; // timer for the exact redraw once the globe rests
  function moved() {
    tip.hidden = true;
    clearTimeout(settle);
    settle = window.setTimeout(() => draw(false), 140);
  }
  function stop() { cancelAnimationFrame(frame); frame = 0; }
  function redraw() {
    moved();
    frame ||= requestAnimationFrame(() => { frame = 0; draw(true); });
  }

  /** Turn the globe so its surface follows a pointer moving by these pixels. */
  function turn(dx: number, dy: number) {
    const r = radius();
    const upright = Math.cos(lat * RAD); // negative while upside down
    lon -= dx / r / RAD / (Math.sign(upright) || 1) / Math.max(0.3, Math.abs(upright));
    lat += dy / r / RAD;
  }
  function zoomBy(factor: number, x = width / 2, y = height / 2) {
    const before = k;
    k = Math.max(1, Math.min(MAX_ZOOM, k * factor));
    const grown = k / before - 1;
    turn(-(x - width / 2) * grown, -(y - height / 2) * grown); // keep what's under the pointer there
  }

  const quick = matchMedia('(prefers-reduced-motion: reduce)');
  function flyTo(next: { lon: number; lat: number; k: number }, duration: number) {
    stop();
    const wrap = (deg: number) => deg - 360 * Math.round(deg / 360);
    lat = wrap(lat);
    const from = { lon, lat, k };
    const turnBy = { lon: wrap(next.lon - lon), lat: next.lat - lat };
    // On long trips, pull back far enough on the way to see where we're going.
    const trip = Math.hypot(turnBy.lon * Math.cos(next.lat * RAD), turnBy.lat) * RAD;
    const dip = Math.max(0, Math.log(Math.sqrt(from.k * next.k) / Math.max(1, 1.5 / trip)));
    const begun = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - begun) / duration));
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      lon = from.lon + turnBy.lon * e;
      lat = from.lat + turnBy.lat * e;
      k = Math.max(1, from.k ** (1 - e) * next.k ** e * Math.exp(-dip * Math.sin(Math.PI * e)));
      moved();
      frame = t < 1 ? requestAnimationFrame(step) : 0;
      draw(true);
    };
    frame = requestAnimationFrame(step);
  }

  // --- pointers -------------------------------------------------------------
  const pointers = new Map<number, [number, number]>();
  let dragging = false;
  const place = (e: MouseEvent): [number, number] => {
    const area = svgEl.getBoundingClientRect();
    return [e.clientX - area.left, e.clientY - area.top];
  };
  /** The middle of the fingers, and how far apart they are. */
  const grip = () => {
    const [a, b = a] = [...pointers.values()];
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, spread: Math.hypot(a[0] - b[0], a[1] - b[1]) };
  };
  function showTip(e: PointerEvent) {
    const id = (e.target as Element).getAttribute('data-id');
    const text = id && label(id);
    tip.hidden = !text;
    if (!text) return;
    const [x, y] = place(e);
    tip.textContent = text;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }
  svgEl.addEventListener('pointerdown', (e) => {
    if (e.button || pointers.size === 2) return;
    stop();
    pointers.set(e.pointerId, place(e));
    dragging = pointers.size === 2;
    showTip(e);
  });
  svgEl.addEventListener('pointermove', (e) => {
    const old = pointers.get(e.pointerId);
    if (!old) { if (!pointers.size) showTip(e); return; }
    const now = place(e);
    if (!dragging && Math.hypot(now[0] - old[0], now[1] - old[1]) < DRAG_FROM) return;
    if (!svgEl.hasPointerCapture(e.pointerId)) svgEl.setPointerCapture(e.pointerId);
    dragging = true;
    const before = grip();
    pointers.set(e.pointerId, now);
    const after = grip();
    if (before.spread && after.spread) zoomBy(after.spread / before.spread, after.x, after.y);
    turn(after.x - before.x, after.y - before.y);
    redraw();
  });
  const release = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (!pointers.size) dragging = false;
  };
  svgEl.addEventListener('pointerup', release);
  svgEl.addEventListener('pointercancel', release);
  svgEl.addEventListener('pointerleave', (e) => {
    if (!dragging) release(e);
    // Lifting a finger also counts as leaving; keep the label until the next tap.
    if (e.pointerType === 'mouse') tip.hidden = true;
  });
  svgEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    stop();
    const pixels = e.deltaY * (e.deltaMode === 1 ? 20 : e.deltaMode ? 400 : 1);
    zoomBy(2 ** (-pixels * (e.ctrlKey ? 0.02 : 0.002)), ...place(e)); // ctrlKey marks a trackpad pinch
    redraw();
  }, { passive: false });

  const zoomTo = (factor: number) => flyTo({ lon, lat: lat - 360 * Math.round(lat / 360), k: Math.max(1, Math.min(MAX_ZOOM, k * factor)) }, quick.matches ? 0 : 200);
  document.getElementById('zoom-in')!.onclick = () => zoomTo(1.6);
  document.getElementById('zoom-out')!.onclick = () => zoomTo(1 / 1.6);

  return {
    update(next, nextRoutes) {
      classes = next;
      routes = nextRoutes.filter(([a, b]) => mainlands.has(a) && mainlands.has(b));
      land.attr('class', (d) => (d.id ? `land ${classes.get(String(d.id)) ?? ''}` : 'land territory'));
      draw(frame !== 0);
    },
    fit(ids, animate = true) {
      const points = ids.flatMap((id) => mainlands.get(id) ?? []);
      if (!points.length) return;
      ({ width, height } = svgEl.getBoundingClientRect());
      const { center, radius: spread } = capAround(points);
      const [w, h] = extentFrom(center, points);
      const fill = (ids.length === 1 ? 0.3 : 0.7) / (0.94 * Math.min(width, height));
      // More than a hemisphere can't all be seen, so show the whole globe.
      const zoom = spread > 1.4 ? 1 : Math.max(1, Math.min(MAX_FIT, fill * Math.min(width / w, height / h)));
      const next = { lon: center[0], lat: center[1], k: zoom };
      if (animate && !quick.matches) { flyTo(next, 900); return; }
      stop();
      clearTimeout(settle);
      tip.hidden = true;
      ({ lon, lat, k } = next);
      draw(false);
    },
  };
}

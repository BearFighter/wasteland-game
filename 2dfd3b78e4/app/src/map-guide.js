// Follows a known route: where the rider is along it, the next turn, and whether they have left it. Also tracks movement.
// No drawing here. Turn names use the angle ranges of the Valhalla routing engine (valhalla/src/baldr/turn.cc).
import { heading, metres } from '../../game/src/life.js';

const RAD = Math.PI / 180, flat = (o, p) => [(p.lon - o.lon) * 111320 * Math.cos(o.lat * RAD), (p.lat - o.lat) * 110540];
export const turnBetween = (a, b) => ((b - a + 540) % 360) - 180;          // -180..180, right is positive
export function turnName(deg) {
  const d = ((Math.round(deg) % 360) + 360) % 360;
  return d <= 10 || d >= 350 ? 'straight' : d < 45 ? 'slight right' : d <= 135 ? 'right' : d < 160 ? 'sharp right' : d <= 200 ? 'turn back' : d < 225 ? 'sharp left' : d <= 315 ? 'left' : 'slight left';
}

export function readRoute(points) {                            // distances along the route, and its turns
  const pts = points.filter((p, i) => !i || metres(points[i - 1], p) > .5), at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + metres(pts[i - 1], pts[i]));
  const length = at.at(-1), route = { pts, at, length, turns: [] };
  // A turn is a change of direction between the stretch before a point and the stretch after it. Recorded tracks bend over
  // many small steps, so each point is judged over REACH metres on both sides and only the sharpest point of a bend counts.
  const REACH = 18, bends = pts.map((p, i) => {
    if (!i || i === pts.length - 1) return null;
    const a = along(route, Math.max(0, at[i] - REACH)), b = along(route, Math.min(length, at[i] + REACH));
    return metres(a, p) < 2 || metres(p, b) < 2 ? null : { at: at[i], lat: p.lat, lon: p.lon, angle: turnBetween(heading(a, p), heading(p, b)), out: heading(p, b) };
  }).filter((b) => b && Math.abs(b.angle) >= 35);
  for (const b of bends) {
    const last = route.turns.at(-1);
    if (last && b.at - last.at < REACH * 1.5 && Math.sign(last.angle) === Math.sign(b.angle)) { if (Math.abs(b.angle) > Math.abs(last.angle)) route.turns[route.turns.length - 1] = b; } else route.turns.push(b);
  }
  for (const t of route.turns) t.name = turnName(t.angle);
  return route;
}
export function along(route, d) {                              // the point d metres from the start
  const { pts, at } = route; let i = at.findIndex((v) => v >= d); if (i < 0) i = at.length - 1; if (i === 0) return pts[0];
  const t = at[i] > at[i - 1] ? (d - at[i - 1]) / (at[i] - at[i - 1]) : 0, p = pts[i - 1], q = pts[i];
  return { lat: p.lat + (q.lat - p.lat) * t, lon: p.lon + (q.lon - p.lon) * t };
}
export function snap(route, me, last = null) {                 // nearest place on the route; a route that crosses itself keeps to where the rider was
  let best = null;
  for (let i = 1; i < route.pts.length; i++) {
    const [ax, ay] = flat(me, route.pts[i - 1]), [bx, by] = flat(me, route.pts[i]), dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const off = Math.hypot(ax + dx * t, ay + dy * t), d = route.at[i - 1] + (route.at[i] - route.at[i - 1]) * t;
    const cost = off + (last === null ? 0 : Math.min(60, Math.max(0, Math.abs(d - last) - 60) * .15) + (d < last - 40 ? 15 : 0));
    if (!best || cost < best.cost) best = { cost, off, along: d };
  }
  return best;
}
// What the rider needs right now. offMetres: how far from the line still counts as on it.
export function guide(route, me, last = null, { offMetres = 35 } = {}) {
  const s = snap(route, me, last), back = along(route, s.along), next = route.turns.find((t) => t.at > s.along + 4) ?? null, left = route.length - s.along;
  if (s.off > Math.max(offMetres, (me.good ?? 0) * 1.5)) return { state: 'off', along: last ?? s.along, off: s.off, towards: heading(me, back), left };
  if (left < 15) return { state: 'end', along: s.along, left };
  return { state: 'on', along: s.along, off: s.off, left, turn: next, toTurn: next ? next.at - s.along : left, ahead: heading(back, along(route, Math.min(route.length, s.along + 12))) };
}

// Position fixes in, steady movement out: distance covered, speed and direction, without the wobble of someone standing still.
export function tracker() {
  let anchor = null, speed = 0, dir = null, total = 0;
  return {
    get total() { return total; }, get speed() { return speed; }, get dir() { return dir; },
    add(fix) {                                                 // { lat, lon, good, speed, heading, time } -> metres covered by this fix
      if (!anchor) { anchor = fix; return 0; }
      const d = metres(anchor, fix), dt = Math.max(.2, (fix.time - anchor.time) / 1000);
      const least = Math.min(12, Math.max(2, (fix.good ?? 5) * .4));
      speed = Number.isFinite(fix.speed) && fix.speed !== null ? fix.speed : d >= least ? d / dt : dt > 4 ? 0 : speed;
      if (d < least) return 0;
      if (d > 150 && d / dt > 45) { anchor = fix; speed = 0; return 0; }   // a jump in the position is not ground covered
      dir = Number.isFinite(fix.heading) && fix.heading !== null && speed > .5 ? fix.heading : heading(anchor, fix);
      anchor = fix; total += d;
      return d;
    },
  };
}

// The rides and hikes built into the game: sorting them, turning them to start at the near end, and how far away they begin.
// No drawing here. The list itself is made by app/town-build/routes.py from open data.
import { metres } from '../../game/src/life.js';

const titled = (r) => ({ ...r, name: r.ends ? `${r.trail}: ${r.ends.join(' to ')}` : r.trail });   // two parts of one long trail are told apart by where they lead
export function unpack(raw) {                                  // the file keeps points as a flat list of numbers to stay small
  return raw.map((r) => titled({ ...r, trail: r.name, tour: true, length: r.metres, points: Array.from({ length: r.points.length / 2 }, (_, i) => ({ lat: r.points[i * 2], lon: r.points[i * 2 + 1] })) }));
}
// A ride can be done from either end, so it starts at the nearer one. Walks keep their start: it is the bottom of the hill.
export function facing(r, from) {
  if (!from || r.loop || r.kind !== 'ride' || metres(from, r.points[0]) <= metres(from, r.points.at(-1))) return r;
  return titled({ ...r, ends: r.ends && [...r.ends].reverse(), points: [...r.points].reverse(), up: r.down, down: r.up, stops: r.stops.map((s) => ({ ...s, along: Math.max(0, r.metres - s.along) })).reverse() });
}
export function arrange(list, { from = null, kind = 'all', sort = 'near' } = {}) {
  const out = list.filter((r) => kind === 'all' || r.kind === kind).map((r) => { const f = facing(r, from); return { ...f, away: from ? metres(from, f.points[0]) : null }; });
  const by = { near: (a, b) => (a.away ?? 0) - (b.away ?? 0), short: (a, b) => a.metres - b.metres, sights: (a, b) => b.score - a.score }[sort];
  return out.sort((a, b) => by(a, b) || b.score - a.score);
}
// The place being passed right now. It may stand well off the path, so what counts is being level with it, or beside it.
export const passing = (r, me, at, beside) => r.stops.find((s) => !s.reached && !s.done && ((at && at.off < 60 && Math.abs(at.along - s.along) < 60) || metres(me, s) <= beside)) ?? null;
// The same trip as a ride in the saved game: its stops are the real landmarks beside it.
export const asRide = (r) => ({ name: r.name, points: r.points, length: r.metres, tour: r.id, kind: r.kind, stops: r.stops.map((s) => ({ id: `${r.id}:${s.id}`, name: s.name, fact: s.fact, credit: s.credit, page: s.page, lat: s.lat, lon: s.lon, along: s.along, off: s.off, done: false, visits: 0 })) });

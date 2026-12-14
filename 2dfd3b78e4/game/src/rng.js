// One seeded random source for the whole game. Its state is a single number, so it saves and replays exactly.
export class Rng {
  constructor(seed = 1) { this.state = seed >>> 0; }
  next() {                                                    // 0 <= n < 1 (mulberry32)
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(lo, hi) { return lo + Math.floor(this.next() * (hi - lo + 1)); }
  percent() { return this.next() * 100; }
  pick(list) { return list[Math.floor(this.next() * list.length)]; }
  weighted(list) {                                            // each entry has a `weight`
    let n = this.next() * list.reduce((s, e) => s + e.weight, 0);
    for (const e of list) if ((n -= e.weight) < 0) return e;
    return list[list.length - 1];
  }
}

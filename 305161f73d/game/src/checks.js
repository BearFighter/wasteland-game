// Hit chance the way the designer asked for it: an honest number with its reasons, one roll, then optional quiet help.
export function chanceFrom(base, reasons, limits) {
  const raw = reasons.reduce((s, r) => s + r.value, base);
  return Math.max(limits.min, Math.min(limits.max, Math.round(raw)));
}

// assist === null means no help at all. Its strength is the designer's to set in data/settings.json.
export function rollHit(rng, shown, { side, streak = { playerMisses: 0, enemyHits: 0 }, downed = 0, assist = null } = {}) {
  const roll = rng.percent();
  let hit = roll < shown, helped = false, adjusted = shown;
  if (assist?.player && side === 'player' && !hit) {
    const a = assist.player;
    adjusted = shown * a.multiplier + (shown >= a.fromShownChance ? streak.playerMisses * a.perMissInARow + downed * a.perAllyDown : 0);
    adjusted = Math.max(shown, Math.min(a.cap, adjusted));
    if (roll < adjusted) hit = helped = true;
  } else if (assist?.enemy && side === 'enemy' && hit) {
    const a = assist.enemy;
    adjusted = Math.max(0, Math.min(shown, shown - streak.enemyHits * a.perHitInARow - downed * a.perAllyDown));
    if (roll >= adjusted) { hit = false; helped = true; }
  }
  return { shown, roll: Math.round(roll * 10) / 10, adjusted: Math.round(adjusted * 10) / 10, hit, helped };
}

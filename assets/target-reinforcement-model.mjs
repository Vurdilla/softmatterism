import { ARENA_CENTER, ARENA_SIZE, DEFAULTS, SENSITIVITIES, SPEED } from './chemical-trail-model.mjs';

export const MIN_RADIUS = 0.03;
export const MAX_RADIUS = 0.30;
const RESET_CLEARANCE = 0.02;
const EPSILON = 1e-12;
export const TARGET_DEFAULTS = Object.freeze({
  x: ARENA_CENTER + 0.50,
  y: ARENA_CENTER,
  radius: 0.10,
  boost: 10,
  halfLife: 1 / DEFAULTS.resetRate,
});

export const TARGET_PRESETS = [
  { name: 'ABP-like', boost: 1, halfLife: 1, translation: 0, decayTime: 32 },
  { name: 'Weak channels', boost: 25, halfLife: 0.75, translation: 0.006, decayTime: 64 },
  { name: 'Strong channels', boost: 80, halfLife: 0.90, translation: 0.009, decayTime: 64 },
].map(({ name, boost, halfLife, translation, decayTime }) => ({
  name,
  parameters: { sensitivity: translation / SENSITIVITIES.translation, decayTime, resetRate: 1 },
  targetSettings: { radius: 0.05, boost, halfLife },
}));

export function moveTarget({ x, y, radius }, previous) {
  x = Math.min(ARENA_SIZE - radius, Math.max(radius, x));
  y = Math.min(ARENA_SIZE - radius, Math.max(radius, y));
  const distance = Math.hypot(x - ARENA_CENTER, y - ARENA_CENTER);
  const clearance = radius + RESET_CLEARANCE;
  if (distance >= clearance) return { x, y, radius };
  const angle = distance > EPSILON ? Math.atan2(y - ARENA_CENTER, x - ARENA_CENTER)
    : Math.atan2(previous.y - ARENA_CENTER, previous.x - ARENA_CENTER);
  return { x: ARENA_CENTER + clearance * Math.cos(angle), y: ARENA_CENTER + clearance * Math.sin(angle), radius };
}

export function radiusLimit({ x, y }) {
  return Math.min(MAX_RADIUS, x, y, ARENA_SIZE - x, ARENA_SIZE - y,
    Math.hypot(x - ARENA_CENTER, y - ARENA_CENTER) - RESET_CLEARANCE);
}

export function isReachable({ x, y, radius }, resetRate) {
  return Math.hypot(x - ARENA_CENTER, y - ARENA_CENTER) - radius <= SPEED / resetRate + EPSILON;
}

export function circleEntryTime(dx, dy, vx, vy, radius) {
  const approach = -(dx * vx + dy * vy);
  if (approach <= 0) return Infinity;
  const speedSquared = vx * vx + vy * vy;
  const cross = dx * vy - dy * vx;
  const discriminant = speedSquared * radius ** 2 - cross ** 2;
  if (discriminant <= EPSILON * speedSquared * radius ** 2) return Infinity;
  // Rationalized smaller quadratic root, stable near the circle.
  return Math.max(0, (dx * dx + dy * dy - radius ** 2) / (approach + Math.sqrt(discriminant)));
}

export function boostDecay(duration, halfLife) {
  return -Math.expm1(-Math.LN2 * duration / halfLife);
}

export class TargetReinforcement {
  constructor(model, onContact) {
    this.model = model;
    this.onContact = onContact;
    this.settings = { ...TARGET_DEFAULTS };
    this.restart();
  }

  restart() {
    this.excess = 0;
    this.contacts = 0;
    this.beginExcursion();
  }

  beginExcursion() {
    this.arrived = false;
    this.inside = this.containsParticle();
  }

  configure(changes) {
    const previous = this.settings;
    const { x, y, radius } = previous;
    const move = changes.x !== undefined || changes.y !== undefined;
    const nextRadius = Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, changes.radius ?? radius));
    const geometry = move
      ? moveTarget({ x: changes.x ?? x, y: changes.y ?? y, radius: nextRadius }, previous) : { x, y, radius };
    if (!move && changes.radius !== undefined) {
      geometry.radius = Math.max(MIN_RADIUS, Math.min(radiusLimit(geometry), changes.radius));
    }
    const moved = Math.abs(geometry.x - previous.x) > EPSILON || Math.abs(geometry.y - previous.y) > EPSILON;
    const resized = Math.abs(geometry.radius - previous.radius) > EPSILON;
    const boost = changes.boost ?? previous.boost;
    const halfLife = changes.halfLife ?? previous.halfLife;
    if (!moved && !resized && boost === previous.boost && halfLife === previous.halfLife) return false;
    this.settings = { ...(moved || resized ? geometry : previous), boost, halfLife };
    if (moved || resized) this.inside = this.containsParticle();
    return true;
  }

  containsParticle() {
    const { x, y, radius } = this.settings;
    return Math.hypot(this.model.x - x, this.model.y - y) <= radius + EPSILON;
  }

  entryTime(vx, vy) {
    if (this.inside) return Infinity;
    const { x, y, radius } = this.settings;
    return circleEntryTime(this.model.x - x, this.model.y - y, vx, vy, radius);
  }

  checkExit() {
    if (this.inside && !this.containsParticle()) this.inside = false;
  }

  contact() {
    this.inside = true;
    this.contacts++;
    this.model.heading += Math.PI;
    this.model.sense();
    this.excess = this.settings.boost - 1;
    const first = !this.arrived;
    this.arrived = true;
    this.onContact?.(this.model.time, first);
  }

  get multiplier() {
    return 1 + this.excess;
  }

  secrete(duration) {
    if (this.excess === 0) return duration;
    const decayRate = Math.LN2 / this.settings.halfLife;
    const lostFraction = boostDecay(duration, this.settings.halfLife);
    const integrated = duration + this.excess * lostFraction / decayRate;
    this.excess *= 1 - lostFraction;
    return integrated;
  }
}

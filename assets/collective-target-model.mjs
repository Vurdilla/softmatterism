import { HIT_RATE_WINDOW, HitRateHistory, MAX_TARGET_SAMPLES, TARGET_SAMPLE_INTERVAL } from './target-hit-rate.mjs';
import { boostDecay, circleEntryTime, TARGET_DEFAULTS } from './target-reinforcement-model.mjs';

export const MIN_TARGET_RADIUS = 0.005;
export const MAX_TARGET_RADIUS = 0.1;
export const TARGET_MARGIN = 0.05;
const WALL_TOLERANCE = 1e-12;

export function defaultCollectiveTarget(side) {
  return { x: side * 0.75, y: side / 2, radius: 0.01, boost: TARGET_DEFAULTS.boost, halfLife: TARGET_DEFAULTS.halfLife };
}

export function fitTarget({ x, y, radius, ...settings }, side) {
  radius = Math.max(MIN_TARGET_RADIUS, Math.min(MAX_TARGET_RADIUS, radius));
  return { ...settings, x: Math.max(radius, Math.min(side - radius, x)),
    y: Math.max(radius, Math.min(side - radius, y)), radius };
}

function minimumImage(distance, side) {
  return distance - side * Math.round(distance / side);
}

export class CollectiveTarget {
  constructor(particles) {
    this.touching = new Uint8Array(particles);
    this.excess = new Float64Array(particles);
    this.approachX = new Float64Array(particles);
    this.approachY = new Float64Array(particles);
    this.approachSecretion = new Float64Array(particles);
    this.secretion = new Float64Array(particles);
    this.arrivals = [];
  }

  restart(settings, model) {
    this.settings = fitTarget(settings, model.side);
    this.excess.fill(0);
    this.contacts = 0;
    this.rate = new HitRateHistory(HIT_RATE_WINDOW);
    this.countSamples = [];
    this.countStart = 0;
    this.placeParticlesOutside(model);
    this.sampleCount(model);
  }

  configure(changes, model) {
    const previous = this.settings;
    const next = fitTarget({ ...previous, ...changes }, model.side);
    if (!Object.keys(next).some((key) => next[key] !== previous[key])) return false;
    this.settings = next;
    if (next.x !== previous.x || next.y !== previous.y || next.radius !== previous.radius) this.placeParticlesOutside(model);
    if (next.boost < previous.boost) {
      for (let i = 0; i < this.excess.length; i++) this.excess[i] = Math.min(this.excess[i], next.boost - 1);
    }
    return true;
  }

  distanceSquared(x, y, side) {
    return minimumImage(x - this.settings.x, side) ** 2 + minimumImage(y - this.settings.y, side) ** 2;
  }

  placeParticlesOutside(model) {
    for (let i = 0; i < this.touching.length; i++) this.touching[i] = this.keepOutside(model, i);
  }

  keepOutside({ x, y, heading, side }, i) {
    const { x: cx, y: cy, radius } = this.settings;
    const dx = minimumImage(x[i] - cx, side);
    const dy = minimumImage(y[i] - cy, side);
    const squared = dx * dx + dy * dy;
    if (squared > (radius + WALL_TOLERANCE) ** 2) return false;
    if (squared < radius ** 2) {
      // Moving or resizing a target can cover particles. Put their centers
      // on the nearest exterior surface without registering a collision.
      const distance = Math.sqrt(squared);
      const nx = distance ? dx / distance : Math.cos(heading[i]);
      const ny = distance ? dy / distance : Math.sin(heading[i]);
      const correction = radius + WALL_TOLERANCE / 2 - distance;
      const nextX = x[i] + correction * nx;
      const nextY = y[i] + correction * ny;
      x[i] = nextX - side * Math.floor(nextX / side);
      y[i] = nextY - side * Math.floor(nextY / side);
    }
    return true;
  }

  entryTime(x, y, vx, vy, side) {
    return circleEntryTime(minimumImage(x - this.settings.x, side), minimumImage(y - this.settings.y, side),
      vx, vy, this.settings.radius);
  }

  reflect(x, y, vx, vy, side) {
    const dx = minimumImage(x - this.settings.x, side);
    const dy = minimumImage(y - this.settings.y, side);
    const twiceNormalComponent = 2 * (vx * dx + vy * dy) / (dx * dx + dy * dy);
    return [vx - twiceNormalComponent * dx, vy - twiceNormalComponent * dy];
  }

  contact(i, time) {
    if (this.touching[i]) return;
    this.touching[i] = 1;
    this.excess[i] = this.settings.boost - 1;
    this.arrivals.push(time);
    this.contacts++;
  }

  secrete(i, duration) {
    if (this.excess[i] === 0) return duration;
    const { halfLife } = this.settings;
    const lost = boostDecay(duration, halfLife);
    const integrated = duration + this.excess[i] * lost * halfLife / Math.LN2;
    this.excess[i] *= 1 - lost;
    return integrated;
  }

  finishStep(model) {
    // Particles are integrated in array order, but the rate history consumes arrivals in time order.
    this.arrivals.sort((a, b) => a - b);
    for (const time of this.arrivals) this.rate.arrival(time);
    this.arrivals.length = 0;
    const sampleSteps = Math.round(TARGET_SAMPLE_INTERVAL / model.stepTime);
    if ((model.steps - this.countStart) % sampleSteps === 0) this.sampleCount(model);
  }

  countNearby({ x, y, side }) {
    const limit = (this.settings.radius + TARGET_MARGIN) ** 2;
    let count = 0;
    for (let i = 0; i < x.length; i++) {
      if (this.distanceSquared(x[i], y[i], side) <= limit) count++;
    }
    return count;
  }

  sampleCount(model, change) {
    this.countSamples.push({ time: model.steps * model.stepTime, count: this.countNearby(model), change });
    if (this.countSamples.length > MAX_TARGET_SAMPLES) this.countSamples.splice(0, Math.floor(MAX_TARGET_SAMPLES / 10));
  }

  change(model, label) {
    this.rate.change(model.steps * model.stepTime, label);
    this.countStart = model.steps;
    this.sampleCount(model, label);
  }

  snapshot(model) {
    const time = model.steps * model.stepTime;
    return { contacts: this.contacts, hitRate: this.rate.snapshot(time),
      nearby: { time, count: this.countNearby(model), samples: this.countSamples } };
  }
}

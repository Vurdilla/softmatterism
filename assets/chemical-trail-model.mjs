import { createRandom } from './chemical-trail-random.mjs';

export const ARENA_SIZE = 2;
export const ARENA_CENTER = ARENA_SIZE / 2;
export const DEFAULTS = Object.freeze({ sensitivity: 1, decayTime: 64, resetRate: 1 });
export const SENSITIVITIES = Object.freeze({ translation: 0.009, rotation: 0.15 });
export const PRESETS = [
  { name: 'ABP-like', translation: 0.001 },
  { name: 'Channels', translation: 0.009 },
  { name: 'Collapse', translation: 0.015 },
].map(({ name, translation }) => ({
  name,
  parameters: { ...DEFAULTS, sensitivity: translation / SENSITIVITIES.translation },
}));

const SIGMA = 0.01;
const CUTOFF = 0.05;
const BETA = 1;
export const SPEED = 1;
const ROTATIONAL_DIFFUSION = 1;
const C0 = 0.001;
const EPSILON = 1e-12;

class ChemicalField {
  constructor(resolution) {
    const dx = ARENA_SIZE / resolution;
    this.padding = Math.ceil(CUTOFF / dx) + 2;
    this.size = resolution + 2 * this.padding;
    this.values = new Float32Array(this.size ** 2);
    this.scale = 1;
    this.dx = dx;
    this.cutoff = CUTOFF / dx;
    this.inverseVariance = (dx / SIGMA) ** 2;
    this.weights = new Float64Array(Math.ceil(2 * this.cutoff) + 1);
  }

  clear() {
    this.values.fill(0);
    this.scale = 1;
  }

  sample(x, y) {
    const column = Math.floor(x);
    const row = Math.floor(y);
    const fx = x - column;
    const fy = y - row;
    const i = row * this.size + column;
    const values = this.values;
    const top = values[i] + fx * (values[i + 1] - values[i]);
    const bottom = values[i + this.size] + fx * (values[i + this.size + 1] - values[i + this.size]);
    return this.scale * (top + fy * (bottom - top));
  }

  gridCoordinate(position) {
    return position / this.dx + this.padding - 0.5;
  }

  decay(factor) {
    // Physical concentration equals each stored value times a common multiplier.
    this.scale *= factor;
    if (this.scale < 1 / 64) {
      for (let i = 0; i < this.values.length; i++) this.values[i] *= this.scale;
      this.scale = 1;
    }
  }

  deposit(x, y, secretion) {
    const cx = this.gridCoordinate(x);
    const cy = this.gridCoordinate(y);
    const { cutoff, inverseVariance, values, weights, size } = this;
    const cutoffSquared = cutoff ** 2;
    // The reference uses the 1-D normal density evaluated at radial distance.
    const peak = BETA * secretion / (Math.sqrt(2 * Math.PI) * SIGMA * this.scale);
    const left = Math.ceil(cx - cutoff);
    const right = Math.floor(cx + cutoff);
    for (let column = left; column <= right; column++) {
      weights[column - left] = Math.exp(-0.5 * (column - cx) ** 2 * inverseVariance);
    }
    for (let row = Math.ceil(cy - cutoff); row <= Math.floor(cy + cutoff); row++) {
      const dySquared = (row - cy) ** 2;
      const reach = Math.sqrt(Math.max(0, cutoffSquared - dySquared));
      const rowWeight = peak * Math.exp(-0.5 * dySquared * inverseVariance);
      const offset = row * size;
      const lastColumn = Math.floor(cx + reach);
      for (let column = Math.ceil(cx - reach); column <= lastColumn; column++) {
        values[offset + column] += rowWeight * weights[column - left];
      }
    }
  }
}

export class ChemicalTrail {
  constructor({ stepTime = 0.0025, resolution = 2000, random = createRandom() } = {}) {
    this.stepTime = stepTime;
    this.field = new ChemicalField(resolution);
    this.random = random;
    this.normalSpare = null;
    this.parameters = { ...DEFAULTS };
    this.time = 0;
    this.age = 0;
    this.resetCount = 0;
    this.resetParticle();
  }

  gaussian() {
    if (this.normalSpare !== null) {
      const value = this.normalSpare;
      this.normalSpare = null;
      return value;
    }
    const radius = Math.sqrt(-2 * Math.log(1 - this.random()));
    const angle = 2 * Math.PI * this.random();
    this.normalSpare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  }

  resetParticle() {
    this.x = ARENA_CENTER;
    this.y = ARENA_CENTER;
    this.heading = 2 * Math.PI * this.random();
    this.age = 0;
    this.sense();
  }

  configure(parameters) {
    Object.assign(this.parameters, parameters);
  }

  reset() {
    this.resetParticle();
    this.resetCount++;
  }

  restart(parameters) {
    this.configure(parameters);
    this.field.clear();
    this.time = 0;
    this.resetCount = 0;
    this.normalSpare = null;
    this.resetParticle();
  }

  sense() {
    const { sensitivity } = this.parameters;
    const nx = Math.cos(this.heading);
    const ny = Math.sin(this.heading);
    let ux = nx;
    let uy = ny;
    let rotation = 0;
    if (sensitivity > 0) {
      const field = this.field;
      const x = field.gridCoordinate(this.x);
      const y = field.gridCoordinate(this.y);
      const denominator = field.sample(x, y) + C0;
      const gx = (field.sample(x + 1, y) - field.sample(x - 1, y)) / (2 * field.dx);
      const gy = (field.sample(x, y + 1) - field.sample(x, y - 1)) / (2 * field.dx);
      const chiT = sensitivity * SENSITIVITIES.translation;
      const chiR = sensitivity * SENSITIVITIES.rotation;
      ux += chiT * gx / denominator;
      uy += chiT * gy / denominator;
      const magnitude = Math.hypot(gx, gy);
      if (magnitude > 0) {
        // sin(2ψ) with ψ measured from the gradient to the heading.
        rotation = 2 * chiR * (gx * nx + gy * ny) * (gx * ny - gy * nx) / (magnitude * denominator);
      }
    }

    const norm = Math.hypot(ux, uy);
    this.velocityX = SPEED * (norm > EPSILON ? ux / norm : nx);
    this.velocityY = SPEED * (norm > EPSILON ? uy / norm : ny);
    return rotation;
  }

  step(onPoint, onReset, target) {
    const { decayTime, resetRate } = this.parameters;
    const interval = 1 / resetRate;
    let remaining = this.stepTime;
    while (remaining > EPSILON) {
      const untilTimer = Math.max(0, interval - this.age);
      const rotation = this.sense();
      const vx = this.velocityX;
      const vy = this.velocityY;
      const edgeX = vx < 0 ? -this.x / vx : vx > 0 ? (ARENA_SIZE - this.x) / vx : Infinity;
      const edgeY = vy < 0 ? -this.y / vy : vy > 0 ? (ARENA_SIZE - this.y) / vy : Infinity;
      const untilBoundary = Math.min(edgeX, edgeY);
      const limit = Math.min(remaining, untilTimer, untilBoundary);
      const untilContact = target?.entryTime(vx, vy) ?? Infinity;
      // A contact at the end of an excursion is processed before the reset.
      const contact = untilContact <= limit + EPSILON;
      const duration = contact ? Math.min(untilContact, limit) : limit;
      const boundary = untilBoundary <= duration + EPSILON;
      const timer = untilTimer <= duration + EPSILON;

      if (duration > EPSILON) {
        const endX = Math.max(0, Math.min(ARENA_SIZE, this.x + vx * duration));
        const endY = Math.max(0, Math.min(ARENA_SIZE, this.y + vy * duration));
        this.heading += rotation * duration + Math.sqrt(2 * ROTATIONAL_DIFFUSION * duration) * this.gaussian();
        this.field.decay(Math.exp(-duration / decayTime));
        const secretion = target ? target.secrete(duration) : duration;
        this.field.deposit((this.x + endX) / 2, (this.y + endY) / 2, secretion);
        this.x = endX;
        this.y = endY;
        this.age += duration;
        this.time += duration;
        remaining -= duration;
        onPoint?.(endX, endY);
      }

      if (contact) target.contact();
      else target?.checkExit();
      if (boundary || timer) {
        this.reset();
        target?.beginExcursion();
        onReset?.(boundary ? 'boundary' : 'timer');
      }
    }
  }
}

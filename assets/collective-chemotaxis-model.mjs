import { SENSITIVITIES as TRAIL_SENSITIVITIES } from './chemical-trail-model.mjs';
import { createRandom } from './chemical-trail-random.mjs';
import { CollectiveTarget } from './collective-target-model.mjs';
import { createDepositionStorage, createSharedDepositionStorage } from './collective-deposition.mjs';

export const PARTICLES = 64;
export const STEP_TIME = 0.0025;
export const COLLECTIVE_TARGET_STEP_TIME = 0.005;
export const GRID_SPACING = 0.001;
export const NEIGHBOR_RADIUS = 0.05;
export const SAMPLE_INTERVAL = 0.05;
export const WINDOW_TIME = 10;
export const DEFAULTS = Object.freeze({ side: 0.5, sensitivity: 1, speed: 1, decayTime: 20 });
export const SENSITIVITIES = Object.freeze({ translation: 0.008, rotation: 0.20 });
export const COLLECTIVE_TARGET_DEFAULTS = Object.freeze({ side: 2, sensitivity: 1, speed: 1, decayTime: 2 });

const REPULSION_STRENGTH = 10; // PPepsilon
const REPULSION_RADIUS = 0.01; // PPsigma
const SIGMA = 0.01;
const CUTOFF = 0.05;
const BETA = 0.5;
const ROTATIONAL_DIFFUSION = 1;
const C0 = 0.001;
const TAU = 2 * Math.PI;

function wrap(value, period) {
  return value - period * Math.floor(value / period);
}

function placeHexagonalCluster(x, y, side) {
  const center = side / 2;
  const spacing = REPULSION_RADIUS / 2;
  const rowHeight = Math.sqrt(3) / 2;
  // GCPS starts at the center and walks each successive hexagonal ring.
  const directions = [[0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1], [1, 0], [0, 1]];
  x[0] = y[0] = center;
  let index = 1;
  for (let ring = 1; index < x.length; ring++) {
    let q = ring;
    let r = 1 - ring;
    for (const [edge, [dq, dr]] of directions.entries()) {
      const length = edge === 0 ? ring - 1 : edge === 6 ? 1 : ring;
      for (let step = 0; step < length && index < x.length; step++) {
        x[index] = center + spacing * (q + r / 2);
        y[index] = center + spacing * rowHeight * r;
        index++;
        q += dq;
        r += dr;
      }
    }
  }
}

// Each unordered pair has a seeded, isotropic direction available at exact overlap.
const overlapX = new Float64Array(PARTICLES ** 2);
const overlapY = new Float64Array(PARTICLES ** 2);
const overlapRandom = createRandom(0xd189);
for (let i = 0; i < PARTICLES; i++) {
  for (let j = i + 1; j < PARTICLES; j++) {
    const angle = TAU * overlapRandom();
    overlapX[i * PARTICLES + j] = Math.cos(angle);
    overlapY[i * PARTICLES + j] = Math.sin(angle);
  }
}

// Optional output arrays let the same pair loop compute forces and count neighbors.
export function measurePairs(x, y, side, forceX, forceY, neighbors) {
  const half = side / 2;
  forceX?.fill(0);
  forceY?.fill(0);
  neighbors?.fill(0);
  for (let i = 0; i < x.length; i++) {
    for (let j = i + 1; j < x.length; j++) {
      let dx = x[i] - x[j];
      let dy = y[i] - y[j];
      if (dx > half) dx -= side;
      else if (dx < -half) dx += side;
      if (dy > half) dy -= side;
      else if (dy < -half) dy += side;
      const rSquared = dx * dx + dy * dy;
      if (neighbors && rSquared < NEIGHBOR_RADIUS ** 2) {
        neighbors[i]++;
        neighbors[j]++;
      }
      if (forceX && rSquared < REPULSION_RADIUS ** 2) {
        const r = Math.sqrt(rSquared);
        const magnitude = REPULSION_STRENGTH * (1 - r / REPULSION_RADIUS);
        const fx = magnitude * (r ? dx / r : overlapX[i * PARTICLES + j]);
        const fy = magnitude * (r ? dy / r : overlapY[i * PARTICLES + j]);
        forceX[i] += fx;
        forceX[j] -= fx;
        forceY[i] += fy;
        forceY[j] -= fy;
      }
    }
  }
}

export class PeriodicField {
  constructor(side, { accelerated = true, simd = false, shared = false, memory, lane = 0 } = {}) {
    this.size = Math.round(side / GRID_SPACING);
    this.scale = 1;
    this.lane = lane;
    this.lanes = 1;
    const weightCount = Math.ceil(2 * CUTOFF / GRID_SPACING) + 1;
    const storage = shared ? createSharedDepositionStorage(this.size ** 2, weightCount, memory, lane) : undefined;
    Object.assign(this, storage ?? createDepositionStorage(this.size ** 2, weightCount, accelerated, simd));
  }

  clear() {
    this.values.fill(0);
    this.scale = 1;
  }

  decay(factor) {
    this.scale *= factor;
    if (this.scale < 1 / 64) {
      for (let i = 0; i < this.values.length; i++) this.values[i] *= this.scale;
      this.scale = 1;
    }
  }

  sample(x, y) {
    const { size, values } = this;
    const gx = x / GRID_SPACING - 0.5;
    const gy = y / GRID_SPACING - 0.5;
    const column = Math.floor(gx);
    const row = Math.floor(gy);
    const fx = gx - column;
    const fy = gy - row;
    const x0 = wrap(column, size);
    const x1 = x0 + 1 === size ? 0 : x0 + 1;
    const y0 = wrap(row, size) * size;
    const y1 = y0 + size === values.length ? 0 : y0 + size;
    const top = values[y0 + x0] + fx * (values[y0 + x1] - values[y0 + x0]);
    const bottom = values[y1 + x0] + fx * (values[y1 + x1] - values[y1 + x0]);
    return this.scale * (top + fy * (bottom - top));
  }

  deposit(x, y, duration) {
    const { size, values, weights, scale, addSpan, weightsOffset } = this;
    const cx = wrap(x / GRID_SPACING - 0.5, size);
    const cy = wrap(y / GRID_SPACING - 0.5, size);
    const cutoff = CUTOFF / GRID_SPACING;
    const inverseVariance = (GRID_SPACING / SIGMA) ** 2;
    const peak = BETA * duration / (Math.sqrt(TAU) * SIGMA * scale);
    const left = Math.ceil(cx - cutoff);
    const right = Math.floor(cx + cutoff);
    for (let column = left; column <= right; column++) {
      weights[column - left] = Math.exp(-0.5 * (column - cx) ** 2 * inverseVariance);
    }
    let firstRow = Math.ceil(cy - cutoff);
    // All supported box grids have a row count divisible by four. Each lane
    // owns interleaved rows, including when a deposition stencil wraps.
    firstRow += wrap(this.lane - firstRow, this.lanes);
    for (let row = firstRow; row <= Math.floor(cy + cutoff); row += this.lanes) {
      const dySquared = (row - cy) ** 2;
      const reach = Math.sqrt(Math.max(0, cutoff ** 2 - dySquared));
      const rowWeight = peak * Math.exp(-0.5 * dySquared * inverseVariance);
      let start = Math.ceil(cx - reach);
      const end = Math.floor(cx + reach);
      const offset = wrap(row, size) * size;
      // Split rows at the seam so the hot loop touches contiguous cells.
      while (start <= end) {
        const column = wrap(start, size);
        const stop = Math.min(end + 1, start + size - column);
        let index = offset + column;
        if (addSpan) {
          addSpan(index * 4, weightsOffset + (start - left) * 8, (index + stop - start) * 4, rowWeight);
          start = stop;
        } else {
          for (; start < stop; start++, index++) values[index] += rowWeight * weights[start - left];
        }
      }
    }
  }
}

class NeighborHistory {
  constructor(stepTime) {
    this.sampleSteps = Math.round(SAMPLE_INTERVAL / stepTime);
    this.windowSteps = Math.round(WINDOW_TIME / stepTime);
    this.capacity = Math.floor(this.windowSteps / this.sampleSteps) + 1;
    this.samples = new Uint8Array(this.capacity * PARTICLES);
    this.totals = new Uint32Array(PARTICLES);
    this.count = 0;
    this.firstStep = 0;
  }

  reset(step) {
    this.totals.fill(0);
    this.count = 0;
    this.firstStep = step;
  }

  add(step, neighbors) {
    const slot = (step - this.firstStep) / this.sampleSteps % this.capacity;
    const offset = slot * PARTICLES;
    if (this.count === this.capacity) {
      for (let i = 0; i < PARTICLES; i++) this.totals[i] -= this.samples[offset + i];
    } else {
      this.count++;
    }
    // Store the per-sample distribution to remove exactly its contributions on expiry.
    this.samples.fill(0, offset, offset + PARTICLES);
    for (const count of neighbors) this.samples[offset + count]++;
    for (let i = 0; i < PARTICLES; i++) this.totals[i] += this.samples[offset + i];
  }

  snapshot(step) {
    // Between sample instants the oldest sample of a full ring has already expired.
    const elapsed = step - this.firstStep;
    const expired = elapsed > this.windowSteps && elapsed % this.sampleSteps !== 0;
    const oldest = (Math.floor(elapsed / this.sampleSteps) + 1) % this.capacity * PARTICLES;
    const samples = this.count - Number(expired);
    const probabilities = Float64Array.from(this.totals, (count, i) =>
      (count - (expired ? this.samples[oldest + i] : 0)) / (samples * PARTICLES));
    const mean = probabilities.reduce((sum, probability, neighbors) => sum + probability * neighbors, 0);
    return { probabilities, mean, samples, elapsed: Math.min(WINDOW_TIME, elapsed * WINDOW_TIME / this.windowSteps) };
  }
}

export class CollectiveChemotaxis {
  constructor({ target, simd = false, multicore = false, side = (target ? COLLECTIVE_TARGET_DEFAULTS : DEFAULTS).side,
    start = 'Random', seed = 1, stepTime = target ? COLLECTIVE_TARGET_STEP_TIME : STEP_TIME,
    parameters = target ? { ...COLLECTIVE_TARGET_DEFAULTS, decayTime: side } : DEFAULTS } = {}) {
    this.stepTime = stepTime;
    this.simd = simd;
    this.multicore = multicore && globalThis.crossOriginIsolated !== false;
    this.sensitivities = target ? TRAIL_SENSITIVITIES : SENSITIVITIES;
    this.noiseScale = Math.sqrt(2 * ROTATIONAL_DIFFUSION * stepTime);
    this.x = new Float64Array(PARTICLES);
    this.y = new Float64Array(PARTICLES);
    this.heading = new Float64Array(PARTICLES);
    this.velocityX = new Float64Array(PARTICLES);
    this.velocityY = new Float64Array(PARTICLES);
    this.forceX = new Float64Array(PARTICLES);
    this.forceY = new Float64Array(PARTICLES);
    this.rotation = new Float64Array(PARTICLES);
    if (target) this.target = new CollectiveTarget(PARTICLES);
    else {
      this.neighbors = new Uint8Array(PARTICLES);
      this.history = new NeighborHistory(stepTime);
    }
    this.restart({ side, start, seed, parameters, target });
  }

  restart({ side, start, seed, parameters, target = this.target?.settings }) {
    if (this.side === side) this.field.clear();
    else this.field = new PeriodicField(side, { simd: this.simd, shared: this.multicore });
    this.side = side;
    this.random = createRandom(seed);
    this.normalSpare = null;
    this.steps = 0;
    this.configure(parameters);
    const center = side / 2;
    if (start === 'Cluster') placeHexagonalCluster(this.x, this.y, side);
    for (let i = 0; i < PARTICLES; i++) {
      this.heading[i] = start === 'Line' ? Math.PI / 2 : TAU * this.random();
      switch (start) {
        case 'Random':
          this.x[i] = side * this.random();
          this.y[i] = side * this.random();
          break;
        case 'Cluster':
          break;
        case 'Center':
          this.x[i] = this.y[i] = center;
          break;
        case 'Line':
          this.x[i] = center;
          this.y[i] = i * side / PARTICLES;
          break;
      }
    }
    this.sense(this.neighbors);
    if (this.target) this.target.restart(target, this);
    else {
      this.history.reset(0);
      this.history.add(0, this.neighbors);
    }
  }

  configure(parameters) {
    this.parameters = { ...this.parameters, ...parameters };
    this.decayFactor = Math.exp(-this.stepTime / this.parameters.decayTime);
    this.chiT = this.parameters.sensitivity * this.sensitivities.translation;
    this.chiR = this.parameters.sensitivity * this.sensitivities.rotation;
  }

  restartHistory(label) {
    if (this.target) {
      this.target.change(this, label);
      return;
    }
    this.history.reset(this.steps);
    measurePairs(this.x, this.y, this.side, null, null, this.neighbors);
    this.history.add(this.steps, this.neighbors);
  }

  gaussian() {
    if (this.normalSpare !== null) {
      const value = this.normalSpare;
      this.normalSpare = null;
      return value;
    }
    const radius = Math.sqrt(-2 * Math.log(1 - this.random()));
    const angle = TAU * this.random();
    this.normalSpare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  }

  sense(neighbors) {
    const { x, y, side, forceX, forceY } = this;
    measurePairs(x, y, side, forceX, forceY, neighbors);
    for (let i = 0; i < PARTICLES; i++) this.senseParticle(i, x[i], y[i]);
  }

  senseParticle(i, x, y) {
    const { field, chiT, chiR } = this;
    const { sensitivity, speed } = this.parameters;
    const nx = Math.cos(this.heading[i]);
    const ny = Math.sin(this.heading[i]);
    let ux = speed * nx + this.forceX[i];
    let uy = speed * ny + this.forceY[i];
    this.rotation[i] = 0;
    if (sensitivity > 0) {
      const dx = GRID_SPACING;
      const denominator = field.sample(x, y) + C0;
      const gx = (field.sample(x + dx, y) - field.sample(x - dx, y)) / (2 * dx);
      const gy = (field.sample(x, y + dx) - field.sample(x, y - dx)) / (2 * dx);
      ux += chiT * gx / denominator;
      uy += chiT * gy / denominator;
      const magnitude = Math.hypot(gx, gy);
      if (magnitude > 0) {
        this.rotation[i] = chiR * (gx * nx + gy * ny) * (gx * ny - gy * nx) / (magnitude * denominator);
      }
    }
    const norm = Math.hypot(ux, uy);
    this.velocityX[i] = speed * (norm > 1e-12 ? ux / norm : nx);
    this.velocityY[i] = speed * (norm > 1e-12 ? uy / norm : ny);
  }

  advanceParticles() {
    const { stepTime, x, y, side, target } = this;
    this.sense();
    for (let i = 0; i < PARTICLES; i++) {
      let fromX = x[i];
      let fromY = y[i];
      let remaining = stepTime;
      let noiseScale = this.noiseScale;
      if (target) {
        target.approachSecretion[i] = 0;
        const vx = this.velocityX[i];
        const vy = this.velocityY[i];
        const entry = target.entryTime(i, fromX, fromY, vx, vy, side);
        if (entry <= stepTime + 1e-12) {
          const approach = Math.min(entry, stepTime);
          target.approachX[i] = fromX + vx * approach;
          target.approachY[i] = fromY + vy * approach;
          target.approachSecretion[i] = target.secrete(i, approach);
          fromX += vx * approach;
          fromY += vy * approach;
          remaining -= approach;
          if (approach > 0) {
            this.heading[i] += this.rotation[i] * approach + Math.sqrt(2 * ROTATIONAL_DIFFUSION * approach) * this.gaussian();
            noiseScale = Math.sqrt(2 * ROTATIONAL_DIFFUSION * remaining);
          }
          this.heading[i] += Math.PI;
          target.contact(i, Math.min(this.steps * stepTime + approach, (this.steps + 1) * stepTime));
          // The field and pair forces still come from the common start of the step.
          this.senseParticle(i, fromX, fromY);
        }
      }
      const dx = this.velocityX[i] * remaining;
      const dy = this.velocityY[i] * remaining;
      x[i] = wrap(fromX + dx, side);
      y[i] = wrap(fromY + dy, side);
      if (remaining > 0) this.heading[i] += this.rotation[i] * remaining + noiseScale * this.gaussian();
      if (target) {
        target.secretion[i] = target.secrete(i, remaining);
        if (target.inside[i] && !target.contains(x[i], y[i], side)) target.inside[i] = 0;
      }
    }
  }

  depositParticles() {
    const { stepTime, x, y, field, target } = this;
    for (let i = 0; i < PARTICLES; i++) {
      if (target?.approachSecretion[i]) field.deposit(target.approachX[i], target.approachY[i], target.approachSecretion[i]);
      const secretion = target ? target.secretion[i] : stepTime;
      if (secretion > 0) field.deposit(x[i], y[i], secretion);
    }
  }

  finishStep() {
    const { x, y, side, field, history, target } = this;
    field.decay(this.decayFactor);
    this.steps++;
    if (target) target.finishStep(this);
    else if ((this.steps - history.firstStep) % history.sampleSteps === 0) {
      measurePairs(x, y, side, null, null, this.neighbors);
      history.add(this.steps, this.neighbors);
    }
  }

  step() {
    this.advanceParticles();
    this.depositParticles();
    this.finishStep();
  }
}

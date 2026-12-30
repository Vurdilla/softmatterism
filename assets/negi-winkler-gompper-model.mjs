import { PeriodicParticleState, TAU, wrap } from './flocking-model.mjs';

export const DIAMETER = 0.01;
export const REFERENCE_TRANSLATIONAL_DIFFUSION = DIAMETER ** 2 / 8;
export const STEP_TIME = 0.00016;
export const DEFAULTS = Object.freeze({
  side: 1, count: 128, propulsion: 0.0875, diffusion: 1,
  translation: REFERENCE_TRANSLATIONAL_DIFFUSION, visionAngle: 45, visionLength: 0.015,
  alignmentRadius: 0.02, vision: 12.5, alignment: 125,
});

const MOMENTUM_TIME = 0.0008;
const REPULSION_CUTOFF = 2 ** (1 / 6) * DIAMETER;
const REPULSION_SQUARED = REPULSION_CUTOFF ** 2;
const CORE = 0.85 * DIAMETER;
const DAMPING = Math.exp(-STEP_TIME / MOMENTUM_TIME);
const HALF_STEP = STEP_TIME / 2;
const HALF_KICK = HALF_STEP / MOMENTUM_TIME;
const MAX_CELLS_PER_SIDE = 24;
const minimumImage = (delta, side) => delta - side * Math.round(delta / side);

export class NegiWinklerGompperModel extends PeriodicParticleState {
  constructor(random = Math.random) {
    super(DEFAULTS, random);
    const capacity = this.x.length;
    this.velocityX = new Float64Array(capacity);
    this.velocityY = new Float64Array(capacity);
    this.visionWeight = new Float64Array(capacity);
    this.visionTurn = new Float64Array(capacity);
    this.alignmentCount = new Uint16Array(capacity);
    this.cell = new Uint16Array(capacity);
    this.next = new Int16Array(capacity);
    this.cellHead = new Int16Array(MAX_CELLS_PER_SIDE ** 2);
    this.start = 'Clustered';
    this.reset();
  }

  configure(name, value) {
    if (value !== this.parameters[name]) {
      super.configure(name, value);
      this.interactionsReady = false;
    }
  }

  setInitialHeading(i) {
    this.setHeading(i, TAU * this.random());
    this.velocityX[i] = this.parameters.propulsion * this.headingX[i];
    this.velocityY[i] = this.parameters.propulsion * this.headingY[i];
  }

  randomize(first, end) {
    const { side } = this.parameters;
    for (let i = first; i < end; i++) {
      let clear;
      do {
        this.x[i] = side * this.random();
        this.y[i] = side * this.random();
        clear = true;
        for (let j = 0; j < i && clear; j++) {
          const dx = minimumImage(this.x[i] - this.x[j], side);
          const dy = minimumImage(this.y[i] - this.y[j], side);
          clear = dx * dx + dy * dy >= REPULSION_SQUARED;
        }
      } while (!clear);
      this.setInitialHeading(i);
    }
  }

  reset() {
    this.interactionsReady = false;
    if (this.start === 'Random') {
      super.reset();
      return;
    }

    this.steps = 0;
    this.normalSpare = undefined;
    const { count, side } = this.parameters;
    const columns = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / columns);
    const angle = TAU * this.random();
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let i = 0; i < count; i++) {
      const u = ((i % columns) - (columns - 1) / 2) * REPULSION_CUTOFF;
      const v = (Math.floor(i / columns) - (rows - 1) / 2) * REPULSION_CUTOFF;
      this.x[i] = side / 2 + cos * u - sin * v;
      this.y[i] = side / 2 + sin * u + cos * v;
      this.setInitialHeading(i);
    }
  }

  fillCells(reach) {
    const { count, side } = this.parameters;
    const cellsPerSide = Math.min(MAX_CELLS_PER_SIDE, Math.floor(side / reach));
    // With fewer than three cells along an axis, periodic neighbors repeat.
    // Use one cell in that case so every unordered pair is still visited once.
    const width = cellsPerSide >= 3 ? cellsPerSide : 1;
    if (width !== this.gridWidth) {
      this.gridWidth = width;
      this.neighborCells = Array.from({ length: width ** 2 }, (_, cell) => {
        if (width === 1) return [0];
        const col = cell % width;
        const row = Math.floor(cell / width);
        const neighbors = [];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            neighbors.push(((row + dy + width) % width) * width + (col + dx + width) % width);
          }
        }
        return neighbors;
      });
    }
    this.cellHead.fill(-1, 0, width ** 2);
    const scale = width / side;
    for (let i = 0; i < count; i++) {
      const cell = Math.floor(this.y[i] * scale) * width + Math.floor(this.x[i] * scale);
      this.cell[i] = cell;
      this.next[i] = this.cellHead[cell];
      this.cellHead[cell] = i;
    }
  }

  measureInteractions() {
    const { count, side, propulsion, translation, visionAngle, visionLength, alignmentRadius, vision, alignment } = this.parameters;
    const { x, y, headingX, headingY, forceX, forceY, visionWeight, visionTurn, alignmentCount, turn } = this;
    const visionRadius = vision > 0 ? 4 * visionLength : 0;
    const polarRadius = alignment > 0 ? alignmentRadius : 0;
    const reach = Math.max(REPULSION_CUTOFF, visionRadius, polarRadius);
    const visionSquared = visionRadius ** 2;
    const polarSquared = polarRadius ** 2;
    const reachSquared = reach ** 2;
    const coneCos = visionAngle === 90 ? 0 : Math.cos(visionAngle * Math.PI / 180);
    // The paper uses epsilon / gamma = D_T (1 + Pe). A reference floor keeps
    // the repulsion when translational noise is turned down to zero.
    const wcaScale = 24 * (Math.max(translation, REFERENCE_TRANSLATIONAL_DIFFUSION) + DIAMETER * propulsion);
    const halfSide = side / 2;
    forceX.fill(0, 0, count);
    forceY.fill(0, 0, count);
    visionWeight.fill(0, 0, count);
    visionTurn.fill(0, 0, count);
    alignmentCount.fill(0, 0, count);
    turn.fill(0, 0, count);
    this.fillCells(reach);

    for (let i = 0; i < count; i++) {
      const hx = headingX[i];
      const hy = headingY[i];
      for (const cell of this.neighborCells[this.cell[i]]) {
        for (let j = this.cellHead[cell]; j > i; j = this.next[j]) {
          let dx = x[j] - x[i];
          let dy = y[j] - y[i];
          if (dx > halfSide) dx -= side;
          else if (dx < -halfSide) dx += side;
          if (dy > halfSide) dy -= side;
          else if (dy < -halfSide) dy += side;
          const squared = dx * dx + dy * dy;
          if (squared > reachSquared) continue;

          if (polarRadius && squared <= polarSquared) {
            const sine = hx * headingY[j] - hy * headingX[j];
            turn[i] += sine;
            turn[j] -= sine;
            alignmentCount[i]++;
            alignmentCount[j]++;
          }
          if (squared >= REPULSION_SQUARED && (!visionRadius || squared > visionSquared)) continue;
          const distance = Math.sqrt(squared);
          if (squared < REPULSION_SQUARED) {
            const coreDistance = Math.max(distance, CORE);
            const inverseSixth = (DIAMETER / coreDistance) ** 6;
            const magnitude = wcaScale * inverseSixth * (2 * inverseSixth - 1) / coreDistance;
            const pairAngle = (i * x.length + j) * 2.399963229728653;
            const fx = magnitude * (distance ? dx / distance : Math.cos(pairAngle));
            const fy = magnitude * (distance ? dy / distance : Math.sin(pairAngle));
            forceX[i] -= fx;
            forceY[i] -= fy;
            forceX[j] += fx;
            forceY[j] += fy;
          }
          if (visionRadius && distance && squared <= visionSquared) {
            const threshold = coneCos * distance;
            const iSeesJ = visionAngle === 180 || hx * dx + hy * dy >= threshold;
            const jSeesI = visionAngle === 180 || -headingX[j] * dx - headingY[j] * dy >= threshold;
            if (!iSeesJ && !jSeesI) continue;
            const weight = Math.exp(-distance / visionLength);
            if (iSeesJ) {
              visionWeight[i] += weight;
              visionTurn[i] += weight * (hx * dy - hy * dx) / distance;
            }
            if (jSeesI) {
              visionWeight[j] += weight;
              visionTurn[j] += weight * (headingY[j] * dx - headingX[j] * dy) / distance;
            }
          }
        }
      }
    }

    for (let i = 0; i < count; i++) {
      turn[i] = alignmentCount[i] ? alignment * turn[i] / alignmentCount[i] : 0;
      if (visionWeight[i]) turn[i] += vision * visionTurn[i] / visionWeight[i];
    }
    this.interactionsReady = true;
  }

  step() {
    const { count, side, propulsion, diffusion, translation } = this.parameters;
    const { velocityX, velocityY, forceX, forceY } = this;
    const angleNoise = Math.sqrt(2 * diffusion * STEP_TIME);
    const velocityNoise = Math.sqrt(translation / MOMENTUM_TIME * (1 - DAMPING ** 2));
    if (!this.interactionsReady) this.measureInteractions();

    // Half kick, half drift, exact Langevin velocity update, half drift, half kick.
    // The propulsion direction is frozen over this translational step.
    for (let i = 0; i < count; i++) {
      const vx = velocityX[i] + HALF_KICK * forceX[i];
      const vy = velocityY[i] + HALF_KICK * forceY[i];
      velocityX[i] = DAMPING * vx + (1 - DAMPING) * propulsion * this.headingX[i]
        + (velocityNoise ? velocityNoise * this.normal() : 0);
      velocityY[i] = DAMPING * vy + (1 - DAMPING) * propulsion * this.headingY[i]
        + (velocityNoise ? velocityNoise * this.normal() : 0);
      this.x[i] = wrap(this.x[i] + HALF_STEP * (vx + velocityX[i]), side);
      this.y[i] = wrap(this.y[i] + HALF_STEP * (vy + velocityY[i]), side);
      const rotation = STEP_TIME * this.turn[i] + (angleNoise ? angleNoise * this.normal() : 0);
      if (rotation) this.setHeading(i, wrap(this.angle[i] + rotation, TAU));
    }
    this.measureInteractions();
    for (let i = 0; i < count; i++) {
      velocityX[i] += HALF_KICK * forceX[i];
      velocityY[i] += HALF_KICK * forceY[i];
    }
    this.steps++;
  }
}

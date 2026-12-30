export const BOX_SIDES = [1, 2, 4];
export const PARTICLE_COUNTS = [1, 2, 4, 8, 16, 32, 64, 128, 256];
export const DEFAULTS = Object.freeze({
  side: 1, count: 64, propulsion: 1, diffusion: 1, perception: 0.1, alignment: 0,
});

export const STEP_TIME = 0.00025;
const REPULSION_STRENGTH = 10;
const REPULSION_RADIUS = 0.01;
export const TAU = 2 * Math.PI;

export const wrap = (value, period) => value - period * Math.floor(value / period);

export class PeriodicParticleState {
  constructor(parameters, random) {
    this.random = random;
    this.parameters = { ...parameters };
    const capacity = PARTICLE_COUNTS.at(-1);
    this.x = new Float64Array(capacity);
    this.y = new Float64Array(capacity);
    this.angle = new Float64Array(capacity);
    this.headingX = new Float64Array(capacity);
    this.headingY = new Float64Array(capacity);
    this.forceX = new Float64Array(capacity);
    this.forceY = new Float64Array(capacity);
    this.turn = new Float64Array(capacity);
  }

  reset() {
    this.steps = 0;
    this.normalSpare = undefined;
    this.randomize(0, this.parameters.count);
  }

  randomize(first, end) {
    const { side } = this.parameters;
    for (let i = first; i < end; i++) {
      this.x[i] = side * this.random();
      this.y[i] = side * this.random();
      this.setHeading(i, TAU * this.random());
    }
  }

  configure(name, value) {
    const previous = this.parameters[name];
    if (value === previous) return;
    this.parameters[name] = value;
    if (name === 'side') {
      const scale = value / previous;
      for (let i = 0; i < this.parameters.count; i++) {
        this.x[i] *= scale;
        this.y[i] *= scale;
      }
    }
    if (name === 'count' && value > previous) this.randomize(previous, value);
  }

  setHeading(i, angle) {
    this.angle[i] = angle;
    this.headingX[i] = Math.cos(angle);
    this.headingY[i] = Math.sin(angle);
  }

  normal() {
    if (this.normalSpare !== undefined) {
      const sample = this.normalSpare;
      this.normalSpare = undefined;
      return sample;
    }
    const radius = Math.sqrt(-2 * Math.log(1 - this.random()));
    const angle = TAU * this.random();
    this.normalSpare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  }
}

export class FlockingModel extends PeriodicParticleState {
  constructor(random = Math.random) {
    super(DEFAULTS, random);
    this.reset();
  }

  measureInteractions() {
    const { count, side, perception, alignment } = this.parameters;
    const { x, y, forceX, forceY, headingX, headingY, turn } = this;
    const halfSide = side / 2;
    const repulsionSquared = REPULSION_RADIUS ** 2;
    const perceptionSquared = alignment > 0 ? perception ** 2 : 0;
    const cutoffSquared = Math.max(repulsionSquared, perceptionSquared);
    forceX.fill(0, 0, count);
    forceY.fill(0, 0, count);
    turn.fill(0, 0, count);

    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        let dx = x[j] - x[i];
        let dy = y[j] - y[i];
        if (dx > halfSide) dx -= side;
        else if (dx < -halfSide) dx += side;
        if (dy > halfSide) dy -= side;
        else if (dy < -halfSide) dy += side;
        const squared = dx * dx + dy * dy;
        if (squared >= cutoffSquared) continue;

        const distance = Math.sqrt(squared);
        // At exact coincidence the bearing is undefined. Choose an arbitrary
        // reproducible axis for separation and omit the angular contribution.
        const overlapAngle = (i * this.x.length + j) * 2.399963229728653;
        const nx = distance ? dx / distance : Math.cos(overlapAngle);
        const ny = distance ? dy / distance : Math.sin(overlapAngle);
        if (squared < repulsionSquared) {
          const magnitude = REPULSION_STRENGTH * (1 - distance / REPULSION_RADIUS);
          const fx = magnitude * nx;
          const fy = magnitude * ny;
          forceX[i] -= fx;
          forceY[i] -= fy;
          forceX[j] += fx;
          forceY[j] += fy;
        }
        if (distance && squared < perceptionSquared) {
          const strength = alignment * (1 - distance / perception);
          // Cross products with opposite pair bearings give signed sine torques.
          turn[i] += strength * (headingX[i] * ny - headingY[i] * nx);
          turn[j] -= strength * (headingX[j] * ny - headingY[j] * nx);
        }
      }
    }
  }

  step() {
    const { count, side, propulsion, diffusion } = this.parameters;
    const noise = Math.sqrt(2 * diffusion * STEP_TIME);
    this.measureInteractions();
    for (let i = 0; i < count; i++) {
      this.x[i] = wrap(this.x[i] + STEP_TIME * (propulsion * this.headingX[i] + this.forceX[i]), side);
      this.y[i] = wrap(this.y[i] + STEP_TIME * (propulsion * this.headingY[i] + this.forceY[i]), side);
      const rotation = STEP_TIME * this.turn[i] + (noise ? noise * this.normal() : 0);
      if (rotation) this.setHeading(i, wrap(this.angle[i] + rotation, TAU));
    }
    this.steps++;
  }
}

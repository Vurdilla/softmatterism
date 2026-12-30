import { PARTICLES } from './collective-chemotaxis-model.mjs';

const WORKER_COUNT = 4;

export function sharedDepositionInputs(state, hasTarget) {
  const x = state.subarray(1, 1 + PARTICLES);
  const y = state.subarray(1 + PARTICLES, 1 + 2 * PARTICLES);
  const target = hasTarget ? {
    approachX: state.subarray(1 + 2 * PARTICLES, 1 + 3 * PARTICLES),
    approachY: state.subarray(1 + 3 * PARTICLES, 1 + 4 * PARTICLES),
    approachSecretion: state.subarray(1 + 4 * PARTICLES, 1 + 5 * PARTICLES),
    secretion: state.subarray(1 + 5 * PARTICLES),
  } : undefined;
  return { x, y, target };
}

export class MulticoreDeposition {
  constructor(model, onChange) {
    this.field = model.field;
    this.workers = [];
    this.ready = false;
    this.failure = false;
    this.control = new Int32Array(new SharedArrayBuffer(2 * Int32Array.BYTES_PER_ELEMENT));
    const hasTarget = Boolean(model.target);
    const valuesPerParticle = hasTarget ? 6 : 2;
    this.state = new Float64Array(new SharedArrayBuffer((1 + valuesPerParticle * PARTICLES) * Float64Array.BYTES_PER_ELEMENT));
    this.inputs = sharedDepositionInputs(this.state, hasTarget);
    const fail = () => {
      this.failure = true;
      this.dispose();
      onChange();
    };
    this.timeout = setTimeout(fail, 5000);
    let readyWorkers = 0;
    try {
      for (let lane = 1; lane < WORKER_COUNT; lane++) {
        const worker = new Worker(new URL('./collective-deposition-worker.mjs', import.meta.url), { type: 'module' });
        this.workers.push(worker);
        worker.onerror = fail;
        worker.onmessage = ({ data }) => {
          if (data.type !== 'ready' || this.failure || !this.workers.length) return;
          if (++readyWorkers === WORKER_COUNT - 1) {
            clearTimeout(this.timeout);
            this.field.lanes = WORKER_COUNT;
            this.ready = true;
            onChange();
          }
        };
        worker.postMessage({ side: model.side, memory: this.field.sharedMemory, lane,
          signals: this.control.buffer, state: this.state.buffer, stepTime: model.stepTime, hasTarget });
      }
    } catch {
      fail();
    }
  }

  step(model) {
    if (!this.ready) {
      model.step();
      return;
    }
    model.advanceParticles();
    this.state[0] = model.field.scale;
    const { x, y, target } = this.inputs;
    x.set(model.x);
    y.set(model.y);
    if (target) {
      target.approachX.set(model.target.approachX);
      target.approachY.set(model.target.approachY);
      target.approachSecretion.set(model.target.approachSecretion);
      target.secretion.set(model.target.secretion);
    }
    Atomics.store(this.control, 1, 0);
    Atomics.add(this.control, 0, 1);
    Atomics.notify(this.control, 0, WORKER_COUNT - 1);
    // This coordinator is the fourth computing worker and owns lane zero.
    model.depositParticles();
    let completed;
    while ((completed = Atomics.load(this.control, 1)) < WORKER_COUNT - 1) {
      if (Atomics.wait(this.control, 1, completed, 5000) === 'timed-out') {
        this.dispose();
        throw new Error('A multicore deposition worker failed to complete the step.');
      }
    }
    model.finishStep();
  }

  dispose() {
    clearTimeout(this.timeout);
    this.ready = false;
    this.field.lanes = 1;
    for (const worker of this.workers) worker.terminate();
    this.workers.length = 0;
  }
}

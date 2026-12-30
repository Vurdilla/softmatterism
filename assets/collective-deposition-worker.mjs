import { depositStep, PeriodicField } from './collective-chemotaxis-model.mjs';
import { sharedDepositionInputs } from './collective-multicore.mjs';

self.onmessage = ({ data }) => {
  const { side, memory, lane, signals, state, stepTime, hasTarget } = data;
  const field = new PeriodicField(side, { simd: true, shared: true, memory, lane });
  if (field.sharedMemory?.buffer.byteLength !== memory.buffer.byteLength || !field.sharedMemory) {
    throw new Error('Unable to bind the shared chemical field.');
  }
  field.lanes = 4;
  const control = new Int32Array(signals);
  const inputs = new Float64Array(state);
  const { x, y, target } = sharedDepositionInputs(inputs, hasTarget);
  let epoch = Atomics.load(control, 0);
  self.postMessage({ type: 'ready' });

  // The coordinator publishes one immutable set of inputs per physics step.
  // Each worker writes only its own rows before signaling completion.
  for (;;) {
    Atomics.wait(control, 0, epoch);
    epoch = Atomics.load(control, 0);
    field.scale = inputs[0];
    depositStep(field, x, y, stepTime, target);
    Atomics.add(control, 1, 1);
    Atomics.notify(control, 1, 1);
  }
};

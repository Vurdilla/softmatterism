import { PARTICLES, PeriodicField } from './collective-chemotaxis-model.mjs';

self.onmessage = ({ data }) => {
  const { side, memory, lane, signals, state, stepTime } = data;
  const field = new PeriodicField(side, { simd: true, shared: true, memory, lane });
  if (field.sharedMemory?.buffer.byteLength !== memory.buffer.byteLength || !field.sharedMemory) {
    throw new Error('Unable to bind the shared chemical field.');
  }
  field.lanes = 4;
  const control = new Int32Array(signals);
  const inputs = new Float64Array(state);
  let epoch = Atomics.load(control, 0);
  self.postMessage({ type: 'ready' });

  // The coordinator publishes one immutable set of inputs per physics step.
  // Each worker writes only its own rows before signaling completion.
  for (;;) {
    Atomics.wait(control, 0, epoch);
    epoch = Atomics.load(control, 0);
    field.scale = inputs[0];
    for (let i = 0; i < PARTICLES; i++) field.deposit(inputs[1 + i], inputs[1 + PARTICLES + i], stepTime);
    Atomics.add(control, 1, 1);
    Atomics.notify(control, 1, 1);
  }
};

import { CollectiveChemotaxis } from './collective-chemotaxis-model.mjs';
import { renderHeatmap } from './collective-chemotaxis-view.mjs';
import { MulticoreDeposition } from './collective-multicore.mjs';

const RATES = { slow: 60, normal: 150, fast: 300, ultra: 800 };
const SIMD_ULTRA_RATE = 1200;
const MULTICORE_ULTRA_RATE = 4000;
const CAPACITY_FRACTIONS = { slow: 0.2, normal: 0.45, fast: 0.75, ultra: 1 };
const FRAME_INTERVAL = 1000 / 30;
const HEATMAP_INTERVAL = 1000 / 15;
const continuation = new MessageChannel();
let model;
let revision;
let running = false;
let runGeneration = 0;
let mode = 'normal';
let timer;
let lastTick;
let nextFrame;
let credit;
let stepCost = 0;
let heatmapCost = 0;
let lastHeatmap = -Infinity;
let multicoreRequested = false;
let pool;

function updatePool() {
  if (!multicoreRequested || mode !== 'ultra' || !model.field.sharedMemory) {
    pool?.dispose();
    pool = undefined;
    return;
  }
  if (!pool) {
    pool = new MulticoreDeposition(model, () => {
      stepCost = 0;
      sendFrame();
    });
  }
}

function sendFrame(forceHeatmap = false) {
  const { field, side, steps, x, y, velocityX, velocityY, history, target } = model;
  const now = performance.now();
  let heatmap;
  if (forceHeatmap || now - lastHeatmap >= HEATMAP_INTERVAL - 1) {
    heatmap = renderHeatmap(field, side, steps === 0);
    if (steps > 0) {
      const cost = performance.now() - now;
      heatmapCost = heatmapCost ? 0.8 * heatmapCost + 0.2 * cost : cost;
    }
    lastHeatmap = now;
  }
  const workerCount = pool?.ready ? 4 : 1;
  const multicoreStatus = !multicoreRequested ? undefined : !field.sharedMemory ? 'unavailable' : pool?.failure ? 'unavailable' :
    mode === 'ultra' && !pool?.ready ? 'starting' : 'ready';
  self.postMessage({ revision, side, steps, time: steps * model.stepTime, x, y, velocityX, velocityY, workerCount, multicoreStatus,
    heatmap, depositionBackend: field.depositionBackend, distribution: history?.snapshot(steps), target: target?.snapshot(model) }, heatmap ? [heatmap] : []);
}

function resetClock(now) {
  credit = 0;
  lastTick = now;
  nextFrame = now + FRAME_INTERVAL;
}

function tick() {
  const now = performance.now();
  // Leave time for rendering and messages, and keep intermediate playback modes
  // distinct on hardware that cannot sustain the configured rate targets.
  const available = Math.max(0.5, 1 - heatmapCost / HEATMAP_INTERVAL);
  const ultraRate = pool?.ready ? MULTICORE_ULTRA_RATE : model.field.depositionBackend === 'WebAssembly SIMD' ? SIMD_ULTRA_RATE : RATES.ultra;
  const capacity = stepCost > 0 ? 850 * available / stepCost : ultraRate;
  const targetRate = mode === 'ultra' ? ultraRate : RATES[mode];
  const rate = Math.min(targetRate, capacity * CAPACITY_FRACTIONS[mode]);
  credit = Math.min(rate * 0.05, credit + (now - lastTick) * rate / 1000);
  lastTick = now;
  const deadline = now + 7;
  let count = 0;
  while (credit >= 1 && performance.now() < deadline) {
    if (pool?.ready) pool.step(model);
    else model.step();
    credit--;
    count++;
  }
  if (count > 0) {
    const cost = (performance.now() - now) / count;
    stepCost = stepCost ? 0.9 * stepCost + 0.1 * cost : cost;
  }
  if (now >= nextFrame) {
    nextFrame += (1 + Math.floor((now - nextFrame) / FRAME_INTERVAL)) * FRAME_INTERVAL;
    sendFrame();
  }
  if (credit >= 1) continuation.port2.postMessage(runGeneration);
  else timer = setTimeout(tick, mode === 'ultra' ? 1 : 4);
}

continuation.port1.onmessage = ({ data }) => {
  if (running && data === runGeneration) tick();
};

self.onmessage = ({ data }) => {
  switch (data.type) {
    case 'restart':
      pool?.dispose();
      pool = undefined;
      multicoreRequested = Boolean(data.multicore);
      if (model) model.restart(data);
      else model = new CollectiveChemotaxis(data);
      revision = data.revision;
      stepCost = 0;
      heatmapCost = 0;
      resetClock(performance.now());
      updatePool();
      sendFrame(true);
      break;
    case 'speed':
      mode = data.speed;
      if (multicoreRequested) {
        stepCost = 0;
        updatePool();
        sendFrame();
      }
      resetClock(performance.now());
      break;
    case 'configure':
      model.configure(data.parameters);
      if (data.targetSettings) model.target?.configure(data.targetSettings, model);
      if (data.commit) {
        model.restartHistory(data.label);
        sendFrame();
      }
      break;
    case 'target-settings':
      if (model.target?.configure(data.changes, model)) {
        model.restartHistory(data.label);
        sendFrame();
      }
      break;
    case 'run':
      if (data.running === running) break;
      running = data.running;
      runGeneration++;
      clearTimeout(timer);
      if (running) {
        resetClock(performance.now());
        tick();
      } else {
        sendFrame(true);
      }
      break;
  }
};

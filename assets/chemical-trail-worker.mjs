import { ARENA_CENTER, ARENA_SIZE, ChemicalTrail } from './chemical-trail-model.mjs';
import { FirstPassageField } from './chemical-trail-mfpt.mjs?v=5';

const FAST_STEPS_PER_SECOND = 1200;
const NORMAL_STEPS_PER_SECOND = FAST_STEPS_PER_SECOND / 10;
const STEPS_PER_SECOND = {
  slow: NORMAL_STEPS_PER_SECOND / 3,
  normal: NORMAL_STEPS_PER_SECOND,
  fast: FAST_STEPS_PER_SECOND,
  ultra: FAST_STEPS_PER_SECOND * 20,
};
const FRAME_INTERVAL = 1000 / 30;
const CHART_INTERVAL = 200;
const MAX_INITIAL_HEADINGS = 100;
const HEATMAP_SIZE = 256;
const VISUAL_SCALE = 0.05;
const VISUAL_MAX = 32;
const COLORS = [
  [252, 248, 239], [244, 216, 174], [224, 161, 112],
  [178, 102, 92], [111, 64, 80], [62, 36, 57],
];
const palette = new Uint32Array(512);
for (let i = 0; i < palette.length; i++) {
  const level = (COLORS.length - 1) * i / (palette.length - 1);
  const color = COLORS[Math.floor(level)];
  const next = COLORS[Math.ceil(level)];
  const t = level % 1;
  const channels = color.map((value, index) => Math.round(value + t * (next[index] - value)));
  new Uint8Array(palette.buffer, 4 * i, 4).set([...channels, 255]);
}

const model = new ChemicalTrail();
const routeOptions = new URL(self.location.href).searchParams;
const [{ HitRateHistory, TARGET_PLOT_WINDOW, TARGET_RATE_WINDOWS }, { TargetReinforcement }] = routeOptions.has('target')
  ? await Promise.all([import('./target-hit-rate.mjs'), import('./target-reinforcement-model.mjs')])
  : [{}, {}];
const firstPassage = routeOptions.has('mfpt') ? new FirstPassageField() : null;
const target = routeOptions.has('target') ? new TargetReinforcement(model, (time, first) => {
  if (first) history.arrival(time);
}) : null;
let rateWindow = TARGET_RATE_WINDOWS?.normal;
function createTargetHistory() {
  return new HitRateHistory(rateWindow, { plotWindow: TARGET_PLOT_WINDOW, retentionWindow: TARGET_RATE_WINDOWS.ultra });
}
let history = target ? createTargetHistory() : null;
let nextChart = 0;
firstPassage?.beginExcursion(model.x, model.y, model.time);
let heatmapMode = 'chemical';
let paths = [[]];
let initialHeadings = [model.heading];
let reset = null;
let revision = 0;
let running = false;
let stepsPerSecond = STEPS_PER_SECOND.normal;
let timer;
let runGeneration = 0;
const continuation = new MessageChannel();
continuation.port1.onmessage = ({ data }) => {
  if (running && data === runGeneration) tick();
};
let lastTick;
let nextFrame;
let stepCredit = 0;
let steps = 0;

function renderHeatmap() {
  const field = model.field;
  const pixels = new Uint32Array(HEATMAP_SIZE ** 2);
  const pixelWidth = ARENA_SIZE / HEATMAP_SIZE;
  const first = field.gridCoordinate(pixelWidth / 2);
  const spacing = pixelWidth / field.dx;
  const upper = (palette.length - 1) / Math.log1p(VISUAL_MAX / VISUAL_SCALE);
  for (let row = 0; row < HEATMAP_SIZE; row++) {
    const gridY = first + row * spacing;
    for (let column = 0; column < HEATMAP_SIZE; column++) {
      const concentration = field.sample(first + column * spacing, gridY);
      const color = Math.min(palette.length - 1, Math.floor(upper * Math.log1p(concentration / VISUAL_SCALE)));
      pixels[row * HEATMAP_SIZE + column] = palette[color];
    }
  }
  return pixels.buffer;
}

function sendFrame(emptyField = false, updateChart = false) {
  const { x, y, velocityX, velocityY, time, resetCount } = model;
  let heatmapSize = HEATMAP_SIZE;
  let heatmap;
  if (heatmapMode === 'mfpt') {
    heatmapSize = firstPassage.size;
    heatmap = firstPassage.render();
  } else {
    heatmap = emptyField ? new Uint32Array(HEATMAP_SIZE ** 2).fill(palette[0]).buffer : renderHeatmap();
  }
  let hitRate;
  const now = performance.now();
  if (history && (updateChart || emptyField || now >= nextChart)) {
    hitRate = history.snapshot(time);
    nextChart = now + CHART_INTERVAL;
  }
  self.postMessage({ x, y, velocityX, velocityY, time, resetCount, reset, paths, initialHeadings, steps, revision, running,
    heatmap, heatmapSize, heatmapMode, radialProfile: firstPassage?.radialProfile(time), hitRate,
    reinforcement: target && { multiplier: target.multiplier, contacts: target.contacts } }, [heatmap]);
  paths = [[]];
}

function appendPoint(x, y) {
  paths.at(-1).push(x, y);
  firstPassage?.advance(x, y, model.time);
}

function beginExcursion(cause) {
  reset = cause;
  firstPassage?.beginExcursion(model.x, model.y, model.time);
  paths.push([ARENA_CENTER, ARENA_CENTER]);
  initialHeadings.push(model.heading);
  if (initialHeadings.length > MAX_INITIAL_HEADINGS) initialHeadings.shift();
}

function tick() {
  const now = performance.now();
  // Bound catch-up work after a stalled timer so controls can stay responsive.
  stepCredit = Math.min(stepsPerSecond * 0.05, stepCredit + (now - lastTick) * stepsPerSecond / 1000);
  lastTick = now;
  const deadline = now + 7;
  while (stepCredit >= 1 && performance.now() < deadline) {
    model.step(appendPoint, beginExcursion, target);
    stepCredit--;
    steps++;
  }
  if (now >= nextFrame) {
    nextFrame += (1 + Math.floor((now - nextFrame) / FRAME_INTERVAL)) * FRAME_INTERVAL;
    sendFrame();
  }
  const ultra = stepsPerSecond === STEPS_PER_SECOND.ultra;
  if (ultra && stepCredit >= 1) {
    // Yield to worker messages without paying a timer delay while work is due.
    continuation.port2.postMessage(runGeneration);
  } else {
    timer = setTimeout(tick, ultra ? 1 : 8);
  }
}

function resetPlaybackClock(now) {
  stepCredit = 0;
  lastTick = now;
  nextFrame = now + FRAME_INTERVAL;
}

self.onmessage = ({ data }) => {
  if (firstPassage && data.type === 'heatmap') {
    heatmapMode = data.mode;
    sendFrame();
  }
  if (data.type === 'speed') {
    stepsPerSecond = STEPS_PER_SECOND[data.speed];
    resetPlaybackClock(performance.now());
    if (target && rateWindow !== TARGET_RATE_WINDOWS[data.speed]) {
      rateWindow = TARGET_RATE_WINDOWS[data.speed];
      history.setWindow(rateWindow, model.time);
      sendFrame(false, true);
    }
  }
  if (target && data.type === 'target-settings' && target.configure(data.changes)) {
    history.change(model.time, data.label);
    sendFrame(false, true);
  }
  if (target && data.type === 'live-parameters') {
    const changed = Object.entries(data.parameters).some(([name, value]) => model.parameters[name] !== value);
    if (changed) {
      model.configure(data.parameters);
      model.sense();
      history.change(model.time, data.label);
      sendFrame(false, true);
    }
  }
  if (data.type === 'restart') {
    model.restart(data.parameters);
    if (target) {
      if (data.targetSettings) target.configure(data.targetSettings);
      target.restart();
      history = createTargetHistory();
    }
    firstPassage?.restart(model.x, model.y, model.time);
    reset = null;
    steps = 0;
    resetPlaybackClock(performance.now());
    revision = data.revision;
    paths = [[model.x, model.y]];
    initialHeadings = [model.heading];
    sendFrame(true);
  }
  if (data.type === 'run' && data.running !== running) {
    running = data.running;
    runGeneration++;
    clearTimeout(timer);
    const now = performance.now();
    if (running) {
      resetPlaybackClock(now);
      tick();
    } else {
      sendFrame(false, true);
    }
  }
};

sendFrame(true);

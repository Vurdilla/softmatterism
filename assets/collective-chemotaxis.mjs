import { playbackControls, sensitivityInput, updatePlaybackSpeed, updateSensitivity } from './chemical-trail-controls.mjs';
import { COLLECTIVE_TARGET_DEFAULTS, DEFAULTS, SENSITIVITIES, PARTICLES, WINDOW_TIME } from './collective-chemotaxis-model.mjs';
import { HEATMAP_SIZE, VISUAL_MAX, PARTICLE_RADIUS, concentrationLevel, drawParticles } from './collective-chemotaxis-view.mjs';
import { attachCollectiveTarget, collectiveTargetCharts, collectiveTargetInputs, collectiveTargetOverlay } from './collective-target.mjs';

const starts = ['Random', 'Cluster', 'Center', 'Line'];
const regimes = [
  { name: 'Get lost', speed: 1.60, boost: 1 },
  { name: 'Channel', speed: 1.00, boost: 1 },
  { name: 'Search', speed: 1.00, boost: 40 },
  { name: 'Focus', speed: 0.50, boost: 40 },
];
const boxLabel = (side) => `${side} × ${side}`;
const usesMulticore = (layout) => layout === 'collective-multicore' || layout === 'collective-target';
const parameterLabels = { sensitivity: 'Chemosensitivity changed', speed: 'Propulsion speed changed', decayTime: 'Chemical decay time changed' };

function modelInput(name, min, max, step = 0.01) {
  return `<input id="collective-${name}" data-parameter="${name}" type="range" min="${min}" max="${max}" step="${step}">`;
}

function slider(name, label, input, lower, upper) {
  return `<div class="trail-control">
    <label for="collective-${name}">${label}</label>
    <span class="trail-value" data-value="${name}" aria-hidden="true"></span>
    <div class="trail-slider">
      <span data-low="${name}" aria-hidden="true">${lower}</span>${input}<span data-high="${name}" aria-hidden="true">${upper}</span>
    </div>
  </div>`;
}

function drawHistogram(canvas, probabilities) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const density = window.devicePixelRatio;
  const context = canvas.getContext('2d');
  if (canvas.width !== Math.round(width * density) || canvas.height !== Math.round(height * density)) {
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
  }
  context.setTransform(density, 0, 0, density, 0, 0);
  context.clearRect(0, 0, width, height);
  const left = 37;
  const top = 11;
  const bottom = height - 32;
  const span = width - left - 8;
  const barWidth = span / PARTICLES;
  context.font = '11px system-ui';
  context.fillStyle = '#5d5652';
  context.strokeStyle = '#ddd5cb';
  context.textAlign = 'right';
  context.beginPath();
  for (const p of [0, 0.25, 0.5, 0.75, 1]) {
    const y = bottom - p * (bottom - top);
    context.moveTo(left, y);
    context.lineTo(left + span, y);
    context.fillText(String(p), left - 5, y + 3);
  }
  context.stroke();
  context.textAlign = 'center';
  const ticks = width < 320 ? [0, 16, 32, 48, 63] : [0, 10, 20, 30, 40, 50, 63];
  for (const n of ticks) context.fillText(String(n), left + (n + 0.5) * barWidth, bottom + 13);
  context.fillText('Neighbor count n', left + span / 2, height - 3);
  context.fillText('P(n)', 11, 11);
  context.fillStyle = '#27615b';
  probabilities.forEach((p, n) => {
    if (p === 0) return;
    const barHeight = p * (bottom - top);
    context.fillRect(left + n * barWidth + 0.3, bottom - barHeight, barWidth - 0.6, barHeight);
  });
}

function newSeed() {
  return crypto.getRandomValues(new BigUint64Array(1))[0];
}

function mount(stage) {
  const layout = stage.dataset.engineLayout;
  const focusing = layout === 'collective-target';
  const multicore = usesMulticore(layout);
  const simd = multicore || layout === 'collective-simd';
  const sides = focusing ? [1, 2, 4] : [0.5, 1, 2];
  const defaults = focusing ? COLLECTIVE_TARGET_DEFAULTS : DEFAULTS;
  const decayMaximum = (side) => focusing ? 10 * side : 100;
  const preview = stage.firstElementChild;
  const panel = document.createElement('div');
  panel.className = 'chemical-trail chemical-trail--compact collective-chemotaxis';
  const timeDigits = 4;
  const readout = `<div class="trail-readout"><span>Simulation time <strong data-time>${(0).toFixed(timeDigits)}</strong></span>${simd ? '<span data-deposition-backend></span>' : ''}${multicore ? '<strong data-worker-count></strong>' : ''}</div>`;
  panel.innerHTML = `
    <figure class="trail-figure">
      ${playbackControls('collective-playback', 'Normal', readout, true)}
      <div class="trail-arena" data-arena>
        <canvas class="trail-heatmap" width="${HEATMAP_SIZE}" height="${HEATMAP_SIZE}" aria-hidden="true"></canvas>
        <canvas class="collective-particles" role="img" aria-label="Periodic arena with 64 particles and velocity arrows" aria-describedby="collective-caption"></canvas>
        ${focusing ? collectiveTargetOverlay : ''}
      </div>
      ${focusing ? collectiveTargetCharts : `<section class="trail-profile collective-histogram" aria-labelledby="collective-histogram-heading">
        <div class="trail-hit-heading">
          <h2 id="collective-histogram-heading">Neighbors within 0.05</h2>
          <span class="trail-hit-summary">Mean <strong data-mean>0.00</strong></span>
        </div>
        <canvas class="trail-profile-chart" role="img" aria-label="Probability distribution of neighbor counts from 0 to 63"></canvas>
        <p data-window></p>
      </section>`}
      <figcaption id="collective-caption">
        <div class="trail-scale-heading"><strong>Chemical concentration</strong><span>Log scale</span></div>
        <div class="trail-scale" aria-hidden="true"><div></div>${[0, 0.05, 0.5, 5, VISUAL_MAX].map((value) =>
          `<span style="--position:${concentrationLevel(value) * 100}%">${value}${value === VISUAL_MAX ? '+' : ''}</span>`).join('')}</div>
        <p>Dots show the particles. Arrows show their velocities when enabled.</p>
      </figcaption>
    </figure>
    <section class="trail-controls" aria-label="Model settings">
      <h2>Model settings</h2>
      <fieldset class="collective-options">
        <legend>${focusing ? 'Regime' : 'Initial condition'}</legend>
        <div class="collective-starts">${focusing ? regimes.map(({ name }) =>
          `<button type="button" class="button secondary" data-regime>${name}</button>`).join('') : starts.map((start) =>
          `<button type="button" class="button secondary" data-start="${start}" aria-pressed="${start === 'Random'}">${start}</button>`).join('')}</div>
      </fieldset>
      <div class="trail-control collective-box">
        <label for="collective-box">Box size</label>
        <span class="trail-value" data-box-value aria-hidden="true"></span>
        <input id="collective-box" type="range" min="0" max="${sides.length - 1}" step="1" value="${sides.indexOf(defaults.side)}">
        <div class="trail-range" aria-hidden="true">${sides.map((side) => `<span>${boxLabel(side)}</span>`).join('')}</div>
      </div>
      ${slider('sensitivity', 'Chemosensitivity', sensitivityInput('collective-sensitivity', SENSITIVITIES), 'Off', 'Stronger')}
      ${slider('speed', 'Propulsion speed', modelInput('speed', 0, 2), 0, 2)}
      ${slider('decayTime', 'Chemical decay time τ꜀', modelInput('decayTime', defaults.side / 10, decayMaximum(defaults.side)), defaults.side / 10, decayMaximum(defaults.side))}
      ${focusing ? collectiveTargetInputs(slider) : ''}
      <div class="trail-actions"><button type="button" class="button primary" data-reset>Reset</button></div>
      <div class="trail-view-options">
        <label><input type="checkbox" data-show-velocities checked> Show particle velocities</label>
      </div>
      ${multicore ? '<p class="trail-range" data-multicore-status hidden>Shared memory is unavailable. Ultra uses one worker.</p>' : ''}
    </section>`;

  const worker = new Worker(new URL('./collective-chemotaxis-worker.mjs', import.meta.url), { type: 'module' });
  const playback = panel.querySelector('#collective-playback');
  const currentSpeed = panel.querySelector('[data-speed-current]');
  const size = panel.querySelector('#collective-box');
  const boxValue = panel.querySelector('[data-box-value]');
  const run = panel.querySelector('[data-playback]');
  const buttons = panel.querySelectorAll('[data-start]');
  const speed = panel.querySelector('#collective-speed');
  const decay = panel.querySelector('#collective-decayTime');
  const showVelocities = panel.querySelector('[data-show-velocities]');
  const time = panel.querySelector('[data-time]');
  const depositionBackend = panel.querySelector('[data-deposition-backend]');
  const workerCount = panel.querySelector('[data-worker-count]');
  const multicoreStatus = panel.querySelector('[data-multicore-status]');
  const mean = panel.querySelector('[data-mean]');
  const windowLabel = panel.querySelector('[data-window]');
  const heat = panel.querySelector('.trail-heatmap').getContext('2d');
  const particles = panel.querySelector('.collective-particles');
  const chart = panel.querySelector('.trail-profile-chart');
  const parameters = { sensitivity: defaults.sensitivity, speed: defaults.speed, decayTime: defaults.decayTime };
  const edited = new Set();
  let side = defaults.side;
  let start = 'Random';
  let seed = newSeed();
  let revision = 0;
  let running = false;
  let editingTarget = false;
  let frame;
  let pendingHeatmap;
  let animation;
  const target = focusing ? attachCollectiveTarget(panel, side, (message) => worker.postMessage(message), (editing) => {
    editingTarget = editing;
    updateRunning();
  }) : undefined;

  function showValue(input) {
    const name = input.dataset.parameter;
    const display = panel.querySelector(`[data-value="${name}"]`);
    if (name === 'sensitivity') return updateSensitivity(input, display, SENSITIVITIES);
    const value = input.valueAsNumber;
    const formatted = value.toFixed(2);
    display.textContent = formatted;
    input.setAttribute('aria-valuetext', name === 'decayTime' ? `${formatted} simulation time units` : formatted);
    return value;
  }

  for (const input of panel.querySelectorAll('[data-parameter]')) {
    const name = input.dataset.parameter;
    input.value = name === 'sensitivity' ? parameters[name] * SENSITIVITIES.translation : parameters[name];
    showValue(input);
    input.addEventListener('input', () => {
      const value = showValue(input);
      if (parameters[name] === value) return;
      parameters[name] = value;
      edited.add(name);
      worker.postMessage({ type: 'configure', parameters: { [name]: value } });
    });
    input.addEventListener('change', () => {
      if (!edited.delete(name)) return;
      worker.postMessage({ type: 'configure', parameters: { [name]: parameters[name] }, commit: true, label: parameterLabels[name] });
    });
  }

  function restart() {
    edited.clear();
    worker.postMessage({ type: 'restart', side, start, seed, parameters, simd, multicore, target: target?.restart(side), revision: ++revision });
  }

  function updateRunning() {
    worker.postMessage({ type: 'run', running: running && !editingTarget });
  }

  run.addEventListener('click', () => {
    running = !running;
    run.setAttribute('aria-label', running ? 'Pause' : 'Play');
    run.toggleAttribute('data-playing', running);
    updateRunning();
  });
  playback.addEventListener('input', () => {
    worker.postMessage({ type: 'speed', speed: updatePlaybackSpeed(playback, currentSpeed) });
  });
  panel.querySelector('[data-reset]').addEventListener('click', () => {
    if (focusing) seed = newSeed();
    restart();
  });
  for (const button of buttons) {
    button.addEventListener('click', () => {
      start = button.dataset.start;
      seed = newSeed();
      for (const option of buttons) option.setAttribute('aria-pressed', option === button);
      restart();
    });
  }
  panel.querySelectorAll('[data-regime]').forEach((button, index) => {
    const regime = regimes[index];
    button.addEventListener('click', () => {
      const motion = { speed: regime.speed, decayTime: decayMaximum(side) };
      const targetSettings = { boost: regime.boost, halfLife: side / 5 };
      const motionChanged = parameters.speed !== motion.speed || parameters.decayTime !== motion.decayTime;
      const targetChanged = target.setBoostSettings(targetSettings);
      if (!motionChanged && !targetChanged) return;

      Object.assign(parameters, motion);
      speed.value = motion.speed;
      decay.value = motion.decayTime;
      showValue(speed);
      showValue(decay);
      edited.delete('speed');
      edited.delete('decayTime');
      worker.postMessage({ type: 'configure', parameters: motion, targetSettings, commit: true, label: `${regime.name} regime applied` });
    });
  });

  function showBoxSize() {
    const nextSide = sides[size.valueAsNumber];
    boxValue.textContent = boxLabel(nextSide);
    size.setAttribute('aria-valuetext', `${nextSide} by ${nextSide}`);
    return nextSide;
  }

  showBoxSize();
  size.addEventListener('input', showBoxSize);
  size.addEventListener('change', () => {
    const nextSide = showBoxSize();
    if (nextSide === side) return;
    side = nextSide;
    decay.min = side / 10;
    decay.max = decayMaximum(side);
    parameters.decayTime = focusing ? side : defaults.decayTime;
    decay.value = parameters.decayTime;
    panel.querySelector('[data-low=decayTime]').textContent = decay.min;
    panel.querySelector('[data-high=decayTime]').textContent = decay.max;
    showValue(decay);
    restart();
  });

  showVelocities.addEventListener('change', () => {
    particles.setAttribute('aria-label', `Periodic arena with 64 particles${showVelocities.checked ? ' and velocity arrows' : ''}`);
    requestDraw();
  });

  function draw() {
    animation = undefined;
    if (!frame || frame.revision !== revision) return;
    const width = particles.clientWidth;
    if (!width) return;
    const pixels = Math.round(width * window.devicePixelRatio);
    if (particles.width !== pixels || particles.height !== pixels) particles.width = particles.height = pixels;
    const context = particles.getContext('2d');
    context.setTransform(pixels / width, 0, 0, pixels / width, 0, 0);
    context.clearRect(0, 0, width, width);
    drawParticles(context, width, frame, showVelocities.checked, focusing ? undefined : PARTICLE_RADIUS);
    if (pendingHeatmap) {
      heat.putImageData(new ImageData(new Uint8ClampedArray(pendingHeatmap), HEATMAP_SIZE), 0, 0);
      pendingHeatmap = undefined;
    }
    time.textContent = frame.time.toFixed(timeDigits);
    if (depositionBackend && depositionBackend.textContent !== frame.depositionBackend) {
      depositionBackend.textContent = frame.depositionBackend;
    }
    if (workerCount) {
      workerCount.textContent = frame.multicoreStatus === 'starting' ? 'Starting 4 workers…' : `${frame.workerCount} ${frame.workerCount === 1 ? 'worker' : 'workers'}`;
      multicoreStatus.hidden = frame.multicoreStatus !== 'unavailable';
    }
    if (target) {
      target.update(frame.target);
      return;
    }
    const { distribution } = frame;
    mean.textContent = distribution.mean.toFixed(2);
    const elapsed = distribution.elapsed < WINDOW_TIME ?
      `Filling window · ${distribution.elapsed.toFixed(2)} / ${WINDOW_TIME} time units` : `Trailing ${WINDOW_TIME} time units`;
    windowLabel.textContent = `${elapsed} · ${distribution.samples} ${distribution.samples === 1 ? 'sample' : 'samples'}`;
    drawHistogram(chart, distribution.probabilities);
  }

  function requestDraw() {
    animation ??= requestAnimationFrame(draw);
  }

  const resize = new ResizeObserver(requestDraw);
  worker.onmessage = ({ data }) => {
    if (data.revision !== revision) return;
    if (!frame) {
      stage.replaceChildren(panel);
      resize.observe(particles);
    }
    if (data.heatmap) pendingHeatmap = data.heatmap;
    frame = data;
    requestDraw();
  };
  worker.onerror = () => {
    worker.terminate();
    resize.disconnect();
    if (animation !== undefined) cancelAnimationFrame(animation);
    stage.replaceChildren(preview);
    const message = document.createElement('p');
    message.textContent = 'The interactive simulation could not start. Reload the page to try again.';
    stage.append(message);
  };
  restart();
}

const stage = document.querySelector('[data-demo-engine]');
if (stage && typeof Worker !== 'undefined') {
  if (usesMulticore(stage.dataset.engineLayout) && !globalThis.crossOriginIsolated) {
    enableSharedMemory().then((ready) => { if (ready) mount(stage); });
  } else mount(stage);
}

async function enableSharedMemory() {
  if (!navigator.serviceWorker) return true;
  const key = `multicore-isolation:${location.pathname}`;
  try {
    // Reload once after the route-scoped worker can add isolation headers.
    // A failed attempt leaves the single-worker fallback available.
    if (sessionStorage.getItem(key)) return true;
    const registration = await navigator.serviceWorker.register('./isolation-worker.js');
    if (!registration.active) {
      await Promise.race([navigator.serviceWorker.ready, new Promise((resolve) => setTimeout(resolve, 4000))]);
    }
    if (registration.active) {
      sessionStorage.setItem(key, '1');
      location.reload();
      return false;
    }
  } catch {
    // Hosting or browser restrictions can prevent a service worker from loading.
  }
  return true;
}

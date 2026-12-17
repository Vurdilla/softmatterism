import { ARENA_CENTER, ARENA_SIZE, DEFAULTS, PRESETS, SENSITIVITIES } from './chemical-trail-model.mjs';
import { MFPT_TICKS, VIRIDIS_COLORS } from './chemical-trail-mfpt.mjs?v=5';
import { drawRadialProfile } from './chemical-trail-profile.mjs?v=3';

const MAX_SENSITIVITY = 2;
const DECAY_TIMES = [0.25, 0.35, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 200, 256, 320, 400, 450, 600, 900];
const RESET_RATES = Array.from({ length: 20 }, (_, index) => (index + 1) / 8);
const formatRate = new Intl.NumberFormat('en', { maximumFractionDigits: 3 });
const RECENT_EXCURSIONS = 6;
const TRAIL_FADE_TIME = 5000;
const ARROW_LENGTH = 21;
const HEADING_LENGTH = 14;
const SPEEDS = ['Slow', 'Normal', 'Fast', 'Ultra'];
const RESET_LABELS = { boundary: 'Boundary', timer: 'Timer' };

async function initialize(stage) {
  const preview = stage.querySelector('.demo-preview');
  const panel = document.createElement('div');
  const compact = stage.dataset.engineLayout === 'compact';
  const hasTarget = stage.dataset.engineLayout === 'target';
  const { attachTargetControls, targetChart, targetHandle, targetInputs } = hasTarget
    ? await import('./target-reinforcement.mjs') : {};
  const startingSpeed = hasTarget ? 'Fast' : 'Normal';
  panel.className = 'chemical-trail';
  panel.classList.toggle('chemical-trail--compact', compact);
  panel.classList.toggle('chemical-trail--target', hasTarget);
  const slider = (input, min, max) => compact ? `<div class="trail-slider">
    <span aria-hidden="true">${min}</span>${input}<span aria-hidden="true">${max}</span>
  </div>` : input;
  const readout = `<div class="trail-readout">
    <span>Simulation time <strong data-time>0.0</strong></span>
    <span>Resets <strong data-resets>0</strong></span>
    ${compact ? '' : '<span data-last-reset hidden></span>'}
  </div>`;
  const playback = `<div class="trail-playback">
        <button class="button primary" type="button" aria-label="Play" data-playback></button>
        <div class="trail-speed">
          <label for="trail-speed">Simulation speed</label>
          <input id="trail-speed" type="range" min="0" max="${SPEEDS.length - 1}" step="1" value="${SPEEDS.indexOf(startingSpeed)}" aria-valuetext="${startingSpeed}">
          <div class="trail-range" aria-hidden="true">${SPEEDS.map((name) => `<span>${name}</span>`).join('')}</div>
          ${compact ? '<p class="trail-speed-current" aria-hidden="true" data-speed-current>Normal</p>' : ''}
        </div>
        ${compact ? readout : ''}
      </div>`;
  panel.innerHTML = `
    <figure class="trail-figure">
      ${hasTarget ? '' : playback}
      <div class="trail-arena">
        <canvas class="trail-heatmap" aria-hidden="true"></canvas>
        <canvas class="trail-particle" role="img" aria-label="Live particle and chemical field in a 2 by 2 arena" aria-describedby="trail-caption"></canvas>
        ${hasTarget ? targetHandle : ''}
      </div>
      ${hasTarget ? targetChart : ''}
      <figcaption id="trail-caption">
        <div data-chemical-legend>
          <div class="trail-scale-heading"><strong>Chemical concentration</strong><span>Log scale</span></div>
          <div class="trail-scale" aria-hidden="true">
            <div></div>
            <span style="--position: 0%">0</span><span style="--position: 17%">0.1</span>
            <span style="--position: 47%">1</span><span style="--position: 82%">10</span>
            <span style="--position: 100%">32</span>
          </div>
        </div>
        ${compact ? `<div data-mfpt-legend hidden>
          <div class="trail-scale-heading"><strong>First-passage time</strong><span>Log scale</span></div>
          <div class="trail-scale" aria-hidden="true">
            <div style="background: linear-gradient(to right, ${VIRIDIS_COLORS.map((color) => `#${color}`).join(', ')})"></div>
            ${MFPT_TICKS.map((time, index) => `<span style="--position: ${100 * index / (MFPT_TICKS.length - 1)}%">${time.toLocaleString('en')}</span>`).join('')}
          </div>
          <p>Cells keep their first visit time until a full simulation reset. White marks unvisited cells.</p>
        </div>` : ''}
        <p>The black dot and arrow show the particle and its velocity. Paths trace recent excursions. ${hasTarget ? 'The small ring marks the central reset point.' : '<span data-heading-caption>Faint lines from the center show the last 100 starting headings.</span>'}</p>
      </figcaption>
    </figure>
    ${compact || hasTarget ? '<div class="trail-sidebar">' : ''}
    ${hasTarget ? playback : ''}
    <section class="trail-controls" aria-labelledby="trail-controls-title">
      <h2 id="trail-controls-title">Controls</h2>
      ${hasTarget ? targetInputs : ''}
      <div class="trail-control">
        <label for="trail-sensitivity">Chemosensitivity</label>
        <span class="trail-value" data-value="sensitivity" aria-hidden="true"></span>
        ${slider(`<input id="trail-sensitivity" data-parameter="sensitivity" type="range" min="0" max="${MAX_SENSITIVITY * SENSITIVITIES.translation}" step="0.0001">`, 'Off', 'Stronger')}
        ${compact ? '' : '<div class="trail-range" aria-hidden="true"><span>Off</span><span>Stronger</span></div>'}
      </div>
      <div class="trail-control">
        <label for="trail-decay">Chemical decay time</label>
        <span class="trail-value" data-value="decayTime" aria-hidden="true"></span>
        ${slider(`<input id="trail-decay" data-parameter="decayTime" type="range" min="0" max="${DECAY_TIMES.length - 1}" step="1"${compact ? '' : ' aria-describedby="trail-decay-help"'}>`, DECAY_TIMES[0], DECAY_TIMES.at(-1))}
        ${compact ? '' : '<p class="trail-range" id="trail-decay-help">τ<sub>c</sub> is the e-folding time.</p>'}
      </div>
      <div class="trail-control">
        <label for="trail-reset-rate">Reset rate</label>
        <span class="trail-value" data-value="resetRate" aria-hidden="true"></span>
        ${slider(`<input id="trail-reset-rate" data-parameter="resetRate" type="range" min="0" max="${RESET_RATES.length - 1}" step="1"${compact ? '' : ' aria-describedby="trail-reset-help"'}>`, RESET_RATES[0], RESET_RATES.at(-1))}
        ${compact ? '' : '<p class="trail-range" id="trail-reset-help">Reaching an edge also triggers a reset.</p>'}
      </div>
      <div class="trail-actions">
        <button class="button primary" type="button" data-reset>${hasTarget ? 'Fresh run' : 'Reset'}</button>
        ${hasTarget ? '' : PRESETS.map(({ name }) => `<button class="button secondary" type="button" data-preset>${name}</button>`).join('')}
      </div>
      ${compact ? `<div class="trail-view-options">
        <label><input type="checkbox" data-show-headings checked> Initial directions</label>
        <fieldset class="trail-heatmap-view" data-heatmap-mode>
          <legend>Heatmap</legend>
          <label><input type="radio" name="trail-heatmap" value="chemical" checked> Chemical field</label>
          <label><input type="radio" name="trail-heatmap" value="mfpt"> MFPT field</label>
        </fieldset>
      </div>` : ''}
      ${compact ? '' : readout}
      <p class="trail-announcement" role="status"></p>
    </section>
    ${compact ? `<section class="trail-profile" aria-labelledby="trail-profile-title">
      <h2 id="trail-profile-title">MFPT(r)</h2>
      <canvas class="trail-profile-chart" role="img" aria-label="Mean first-passage time by distance from the center" aria-describedby="trail-profile-note"></canvas>
      <div class="trail-profile-key">
        <span>≤ 10% unvisited</span><span>&gt; 10% unvisited</span>
      </div>
      <p id="trail-profile-note">Unvisited cells use the current simulation time.</p>
    </section>` : ''}${compact || hasTarget ? '</div>' : ''}`;

  const arena = panel.querySelector('.trail-arena');
  const heatmap = panel.querySelector('.trail-heatmap');
  const canvas = panel.querySelector('.trail-particle');
  const profileCanvas = panel.querySelector('.trail-profile-chart');
  const heatContext = heatmap.getContext('2d');
  const context = canvas.getContext('2d');
  if (!heatContext || !context) return;

  const workerUrl = new URL('./chemical-trail-worker.mjs', import.meta.url);
  workerUrl.search = new URL(import.meta.url).search;
  if (compact) workerUrl.searchParams.set('mfpt', '1');
  if (hasTarget) workerUrl.searchParams.set('target', '1');
  const worker = new Worker(workerUrl, { type: 'module' });
  const playButton = panel.querySelector('[data-playback]');
  const speedInput = panel.querySelector('#trail-speed');
  const currentSpeed = panel.querySelector('[data-speed-current]');
  const controls = [...panel.querySelectorAll('[data-parameter]')];
  const time = panel.querySelector('[data-time]');
  const resets = panel.querySelector('[data-resets]');
  const lastReset = panel.querySelector('[data-last-reset]');
  const announcement = panel.querySelector('.trail-announcement');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let paths = [{ points: [ARENA_CENTER, ARENA_CENTER], updatedAt: 0 }];
  let state;
  let lastResetAt = -Infinity;
  let revision = 0;
  let ready = false;
  let playing = false;
  let showHeadings = !hasTarget;
  let heatmapMode = 'chemical';
  let inView = true;
  let animation;
  let nextPausedDraw = 0;
  let editingTarget = false;
  const targetControls = hasTarget ? attachTargetControls(panel, (data) => worker.postMessage(data), (editing) => {
    editingTarget = editing;
    updateRunning();
  }, reducedMotion) : null;
  if (hasTarget) worker.postMessage({ type: 'speed', speed: startingSpeed.toLowerCase() });

  function updateValue(input) {
    const name = input.dataset.parameter;
    const rawValue = input.valueAsNumber;
    const display = panel.querySelector(`[data-value="${name}"]`);
    let value;
    let spoken;
    if (name === 'sensitivity') {
      value = rawValue / SENSITIVITIES.translation;
      const translation = rawValue.toFixed(5);
      const rotation = (value * SENSITIVITIES.rotation).toFixed(4);
      display.innerHTML = `χ<sub>T</sub> ${translation} · χ<sub>R</sub> ${rotation}`;
      spoken = `Translational sensitivity ${translation}. Rotational sensitivity ${rotation}.`;
    } else if (name === 'decayTime') {
      value = DECAY_TIMES[rawValue];
      display.textContent = `${value} time units`;
      spoken = display.textContent;
    } else {
      value = RESET_RATES[rawValue];
      const rate = formatRate.format(value);
      const interval = (1 / value).toFixed(2);
      display.textContent = `${rate} per unit · every ${interval} units`;
      spoken = `${rate} resets per time unit. Interval ${interval} time units.`;
    }
    input.setAttribute('aria-valuetext', spoken);
    return value;
  }

  function showParameters(parameters) {
    for (const input of controls) {
      const name = input.dataset.parameter;
      const value = parameters[name];
      input.value = name === 'decayTime' ? DECAY_TIMES.indexOf(value)
        : name === 'resetRate' ? RESET_RATES.indexOf(value) : value * SENSITIVITIES.translation;
      updateValue(input);
    }
  }

  function restart(parameters, message) {
    revision++;
    paths = [{ points: [], updatedAt: 0 }];
    lastResetAt = -Infinity;
    heatContext.clearRect(0, 0, heatmap.width, heatmap.height);
    requestDraw();
    worker.postMessage({ type: 'restart', parameters, revision });
    announcement.textContent = message;
  }

  function setPlaying(next) {
    playing = next;
    playButton.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    playButton.toggleAttribute('data-playing', playing);
    updateRunning();
  }
  panel.querySelector('[data-reset]').addEventListener('click', () => {
    restart(undefined, 'Simulation reset and playback started.');
    setPlaying(true);
  });

  for (const input of controls) {
    input.addEventListener('input', () => {
      const name = input.dataset.parameter;
      const value = updateValue(input);
      const parameters = { [name]: value };
      if (targetControls) {
        if (name === 'resetRate') targetControls.updateResetRate(value);
        worker.postMessage({ type: 'live-parameters', parameters, label: `${input.labels[0].textContent} changed` });
      } else {
        restart(parameters, 'Simulation restarted with the updated setting.');
      }
    });
  }
  panel.querySelectorAll('[data-preset]').forEach((button, index) => {
    const { name, parameters } = PRESETS[index];
    button.addEventListener('click', () => {
      showParameters(parameters);
      restart(parameters, `${name} preset applied. Simulation reset.`);
    });
  });
  playButton.addEventListener('click', () => setPlaying(!playing));
  speedInput.addEventListener('input', () => {
    const speed = SPEEDS[speedInput.valueAsNumber];
    speedInput.setAttribute('aria-valuetext', speed);
    if (currentSpeed) currentSpeed.textContent = speed;
    worker.postMessage({ type: 'speed', speed: speed.toLowerCase() });
  });

  if (compact) {
    const headingToggle = panel.querySelector('[data-show-headings]');
    const heatmapOptions = panel.querySelector('[data-heatmap-mode]');
    const chemicalLegend = panel.querySelector('[data-chemical-legend]');
    const mfptLegend = panel.querySelector('[data-mfpt-legend]');
    headingToggle.addEventListener('change', () => {
      showHeadings = headingToggle.checked;
      panel.querySelector('[data-heading-caption]').hidden = !showHeadings;
      requestDraw();
    });
    heatmapOptions.addEventListener('change', ({ target }) => {
      heatmapMode = target.value;
      const showMfpt = heatmapMode === 'mfpt';
      arena.dataset.heatmap = heatmapMode;
      canvas.setAttribute('aria-label', `Live particle and ${showMfpt ? 'first-passage times' : 'chemical field'} in a 2 by 2 arena`);
      chemicalLegend.hidden = showMfpt;
      mfptLegend.hidden = !showMfpt;
      heatContext.clearRect(0, 0, heatmap.width, heatmap.height);
      worker.postMessage({ type: 'heatmap', mode: heatmapMode });
    });
  }

  function draw(now) {
    animation = undefined;
    if (!state || !ready) return;
    if (!state.running && now + 1 < nextPausedDraw) {
      requestDraw();
      return;
    }
    nextPausedDraw = now + 1000 / 30;
    const width = arena.clientWidth;
    if (!width) return;
    const scale = width / ARENA_SIZE;
    const pixelSize = Math.round(width * Math.min(2, devicePixelRatio));
    if (canvas.width !== pixelSize || canvas.height !== pixelSize) canvas.width = canvas.height = pixelSize;
    context.setTransform(pixelSize / width, 0, 0, pixelSize / width, 0, 0);
    context.clearRect(0, 0, width, width);
    context.lineJoin = 'round';
    context.lineCap = 'round';
    let fading = false;
    for (const [index, { points, updatedAt }] of paths.entries()) {
      const opacity = Math.min(1, 1 - (now - updatedAt) / TRAIL_FADE_TIME);
      if (points.length < 4 || opacity <= 0) continue;
      fading = true;
      const current = index === paths.length - 1;
      context.beginPath();
      context.moveTo(points[0] * scale, points[1] * scale);
      for (let i = 2; i < points.length; i += 2) context.lineTo(points[i] * scale, points[i + 1] * scale);
      if (current) {
        context.globalAlpha = opacity;
        context.strokeStyle = '#fff8e8';
        context.lineWidth = 3;
        context.stroke();
      }
      context.globalAlpha = opacity * (current ? 1 : 0.24 + 0.1 * index);
      context.strokeStyle = current ? '#172c3c' : '#3a5369';
      context.lineWidth = current ? 1.5 : 1.15;
      context.stroke();
      context.globalAlpha = 1;
    }

    const center = width / 2;
    if (showHeadings && state.revision === revision) {
      context.strokeStyle = '#0e2e41';
      context.lineWidth = 2.25;
      context.globalAlpha = 0.4;
      for (const heading of state.initialHeadings) {
        context.beginPath();
        context.moveTo(center, center);
        context.lineTo(center + HEADING_LENGTH * Math.cos(heading), center + HEADING_LENGTH * Math.sin(heading));
        context.stroke();
      }
      context.globalAlpha = 1;
    }
    context.strokeStyle = '#172c3c';
    context.lineWidth = 1.25;
    context.beginPath();
    context.arc(center, center, 5, 0, 2 * Math.PI);
    if (hasTarget) {
      context.strokeStyle = '#fff8e8';
      context.lineWidth = 3.5;
      context.stroke();
      context.strokeStyle = '#172c3c';
      context.lineWidth = 1.25;
    }
    context.stroke();
    const elapsed = now - lastResetAt;
    if (elapsed < 440) {
      const progress = Math.max(0, elapsed / 440);
      context.beginPath();
      context.arc(center, center, reducedMotion.matches ? 10 : 8 + progress * 15, 0, 2 * Math.PI);
      context.strokeStyle = '#7c3f55';
      context.lineWidth = 2;
      context.globalAlpha = reducedMotion.matches ? 0.8 : 1 - progress;
      context.stroke();
      context.globalAlpha = 1;
    }

    const { x, y, velocityX: vx, velocityY: vy } = state;
    const px = x * scale;
    const py = y * scale;
    const tipX = px + ARROW_LENGTH * vx;
    const tipY = py + ARROW_LENGTH * vy;
    context.beginPath();
    context.moveTo(px, py);
    context.lineTo(tipX, tipY);
    context.moveTo(tipX - 6 * vx + 3.5 * vy, tipY - 6 * vy - 3.5 * vx);
    context.lineTo(tipX, tipY);
    context.lineTo(tipX - 6 * vx - 3.5 * vy, tipY - 6 * vy + 3.5 * vx);
    context.strokeStyle = '#fff8e8';
    context.lineWidth = 3.75;
    context.stroke();
    context.strokeStyle = '#111315';
    context.lineWidth = 1.7;
    context.stroke();
    context.beginPath();
    context.arc(px, py, 4.6, 0, 2 * Math.PI);
    context.strokeStyle = '#fff8e8';
    context.lineWidth = 2;
    context.stroke();
    context.fillStyle = '#111315';
    context.fill();
    if (profileCanvas && state.radialProfile && state.revision === revision) {
      drawRadialProfile(profileCanvas, state.radialProfile);
    }
    if (!state.running && inView && (fading || elapsed < 440)) requestDraw();
  }

  function requestDraw() {
    if (animation === undefined) animation = requestAnimationFrame(draw);
  }

  function updateRunning() {
    worker.postMessage({ type: 'run', running: ready && playing && inView && !document.hidden && !editingTarget });
  }

  const intersection = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updateRunning();
    if (inView) requestDraw();
  });
  const resize = new ResizeObserver(requestDraw);
  document.addEventListener('visibilitychange', updateRunning);

  worker.addEventListener('message', ({ data }) => {
    if (data.revision !== revision) return;
    if (!ready) {
      showParameters(DEFAULTS);
      stage.append(panel);
      preview.hidden = true;
      ready = true;
      intersection.observe(panel);
      resize.observe(arena);
      if (profileCanvas) resize.observe(profileCanvas);
    }
    if (data.heatmapMode === heatmapMode) {
      if (heatmap.width !== data.heatmapSize || heatmap.height !== data.heatmapSize) {
        heatmap.width = heatmap.height = data.heatmapSize;
      }
      heatContext.putImageData(new ImageData(new Uint8ClampedArray(data.heatmap), data.heatmapSize), 0, 0);
    }
    const now = performance.now();
    if (data.running && state && !state.running && paths.at(-1).points.length > 2) {
      // Continue from the paused position while the earlier line keeps fading.
      paths.push({ points: [state.x, state.y], updatedAt: now });
    }
    const current = paths.at(-1);
    if (data.paths[0].length) {
      current.points.push(...data.paths[0]);
      current.updatedAt = now;
    }
    for (const points of data.paths.slice(1)) paths.push({ points, updatedAt: now });
    paths = paths.slice(-RECENT_EXCURSIONS);
    if (data.resetCount > (state?.resetCount ?? 0)) lastResetAt = now;
    state = data;
    targetControls?.update(data);
    time.textContent = data.time.toFixed(1);
    resets.textContent = data.resetCount;
    if (lastReset) {
      lastReset.hidden = !data.reset;
      lastReset.textContent = data.reset ? `Last reset · ${RESET_LABELS[data.reset]}` : '';
    }
    requestDraw();
  });

  worker.addEventListener('error', () => {
    ready = false;
    intersection.disconnect();
    resize.disconnect();
    targetControls?.disconnect();
    document.removeEventListener('visibilitychange', updateRunning);
    worker.terminate();
    panel.remove();
    preview.hidden = false;
  });
}

const stage = document.querySelector('[data-demo-engine]');
if (stage) await initialize(stage);

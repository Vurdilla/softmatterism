import { ARENA_CENTER, ARENA_SIZE, DEFAULTS } from './chemical-trail-model.mjs';
import { HIT_RATE_WINDOW } from './target-hit-rate.mjs';
import { isReachable, MIN_RADIUS, moveTarget, radiusLimit, TARGET_DEFAULTS } from './target-reinforcement-model.mjs';

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 3 });
const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export const targetHandle = `<button type="button" class="trail-target" aria-label="Target" aria-describedby="trail-target-help"></button>`;

export const targetChart = `<section class="trail-hit-rate" aria-labelledby="trail-hit-rate-title">
  <div class="trail-hit-heading">
    <h2 id="trail-hit-rate-title">Target hit rate</h2>
    <span class="trail-secretion">Secretion <strong data-secretion>1.00×</strong></span>
  </div>
  <canvas class="trail-hit-chart" role="img" aria-label="First arrivals per simulation time unit over time" aria-describedby="trail-hit-summary"></canvas>
  <div class="trail-hit-summary" id="trail-hit-summary">
    <span>Rate <strong data-hit-rate>—</strong></span><span>Arrivals <strong data-arrivals>0</strong></span>
    <span>Window <strong>${HIT_RATE_WINDOW} time units</strong></span><span data-filling>Window filling</span>
  </div>
  <p class="trail-hit-key" data-change-key hidden></p>
</section>`;

export const targetInputs = `
  <p id="trail-target-help">Drag the target or use the arrow keys when it is focused.</p>
  <p class="trail-reachability" data-reachability role="status" hidden>The reset timer is too short to reach the target.</p>
  ${[
    ['radius', 'Target radius', MIN_RADIUS, 0.30, 0.001],
    ['boost', 'Secretion boost', 1, 100, 1],
    ['halfLife', 'Boost half-life', 0.05, 5, 0.05],
  ].map(([name, label, min, max, step]) => `<div class="trail-control">
    <label for="trail-target-${name}">${label}</label>
    <span class="trail-value" data-target-value="${name}" aria-hidden="true"></span>
    <input id="trail-target-${name}" data-target-setting="${name}" type="range" min="${min}" max="${max}" step="${step}" value="${TARGET_DEFAULTS[name]}">
  </div>`).join('')}`;

function drawHitRate(canvas, { samples, time, rate }) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const resolution = Math.min(2, devicePixelRatio);
  canvas.width = Math.round(width * resolution);
  canvas.height = Math.round(height * resolution);
  const context = canvas.getContext('2d');
  context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);

  const points = [...samples, { time, rate }];
  const start = samples[0]?.time ?? 0;
  const xStep = Math.max(1, Math.ceil((time - start) / 4));
  const peak = Math.max(0.2, ...points.map((point) => point.rate ?? 0));
  const unit = 10 ** Math.floor(Math.log10(peak / 4));
  const yStep = [1, 2, 2.5, 5, 10].find((value) => value * unit >= peak / 4) * unit;
  const left = 39;
  const right = width - 19;
  const top = 23;
  const bottom = height - 34;
  const px = (value) => left + (value - start) / (4 * xStep) * (right - left);
  const py = (value) => bottom - value / (4 * yStep) * (bottom - top);

  context.font = '11px system-ui, sans-serif';
  context.fillStyle = '#555651';
  context.fillText('Hits per time unit', left, 12);
  context.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const y = py(yStep * i);
    context.strokeStyle = i === 0 ? '#9b908a' : '#e1dcd7';
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(right, y);
    context.stroke();
    context.fillText(number.format(yStep * i), left - 6, y + 4);
  }
  context.textAlign = 'center';
  for (let i = 0; i <= 4; i++) {
    const tick = start + i * xStep;
    context.fillText(number.format(xStep >= 10 ? Math.round(tick) : tick), px(tick), bottom + 15);
  }
  context.fillText('Simulation time', (left + right) / 2, height - 2);

  context.strokeStyle = '#93553c';
  context.setLineDash([3, 3]);
  context.beginPath();
  for (const point of samples) {
    if (!point.change) continue;
    const x = px(point.time);
    context.moveTo(x, top);
    context.lineTo(x, bottom);
  }
  context.stroke();
  context.setLineDash([]);

  context.strokeStyle = '#355d59';
  context.lineWidth = 1.8;
  context.lineJoin = 'round';
  context.beginPath();
  let drawing = false;
  for (const point of points) {
    if (point.rate === null) {
      drawing = false;
    } else if (drawing) {
      context.lineTo(px(point.time), py(point.rate));
    } else {
      context.moveTo(px(point.time), py(point.rate));
      drawing = true;
    }
  }
  context.stroke();
  if (rate !== null) {
    context.fillStyle = context.strokeStyle;
    context.beginPath();
    context.arc(px(time), py(rate), 2.5, 0, 2 * Math.PI);
    context.fill();
  }
}

export function attachTargetControls(panel, send, setEditing, reducedMotion) {
  const arena = panel.querySelector('.trail-arena');
  const handle = panel.querySelector('.trail-target');
  const chart = panel.querySelector('.trail-hit-chart');
  const radius = panel.querySelector('[data-target-setting="radius"]');
  const hint = panel.querySelector('[data-reachability]');
  const boost = panel.querySelector('[data-secretion]');
  const shownRate = panel.querySelector('[data-hit-rate]');
  const count = panel.querySelector('[data-arrivals]');
  const filling = panel.querySelector('[data-filling]');
  const change = panel.querySelector('[data-change-key]');
  let geometry = { ...TARGET_DEFAULTS };
  let resetRate = DEFAULTS.resetRate;
  let drag;
  let resizePointer;
  let contactCount = 0;
  let flash;
  let hitRate;

  function showValue(input, value) {
    const { targetSetting: name } = input.dataset;
    const text = name === 'boost' ? `${number.format(value)}×`
      : `${number.format(value)} ${name === 'radius' ? 'length' : 'time'} ${value === 1 ? 'unit' : 'units'}`;
    panel.querySelector(`[data-target-value="${name}"]`).textContent = text;
    input.setAttribute('aria-valuetext', text);
  }

  function showTarget({ x, y, radius: r }) {
    handle.style.left = `${x / ARENA_SIZE * 100}%`;
    handle.style.top = `${y / ARENA_SIZE * 100}%`;
    handle.style.setProperty('--target-diameter', `${r * 2 / ARENA_SIZE * 100}%`);
    hint.hidden = isReachable({ x, y, radius: r }, resetRate);
  }

  function commitTarget(next, label) {
    const changes = {};
    for (const name of ['x', 'y', 'radius']) {
      if (Math.abs(next[name] - geometry[name]) > 1e-12) changes[name] = next[name];
    }
    geometry = { ...geometry, ...changes };
    showTarget(geometry);
    radius.max = Math.floor((radiusLimit(geometry) + 1e-12) * 1000) / 1000;
    radius.value = geometry.radius;
    showValue(radius, geometry.radius);
    handle.setAttribute('aria-label', `Target at ${number.format(geometry.x - ARENA_CENTER)} horizontal and ${number.format(ARENA_CENTER - geometry.y)} vertical from center`);
    if (Object.keys(changes).length) send({ type: 'target-settings', changes, label });
  }

  function offset(x, y) {
    return moveTarget({ x, y, radius: geometry.radius }, geometry);
  }

  function movePointer(event) {
    const scale = ARENA_SIZE / arena.clientWidth;
    return offset(geometry.x + (event.clientX - drag.x) * scale, geometry.y + (event.clientY - drag.y) * scale);
  }

  function finishDrag(commit, event) {
    const pointer = drag.id;
    const next = commit ? movePointer(event) : geometry;
    drag = undefined;
    if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
    handle.removeAttribute('data-dragging');
    commitTarget(next, 'Target moved');
    setEditing(false);
  }

  handle.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || drag || resizePointer !== undefined) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    handle.setPointerCapture(event.pointerId);
    handle.setAttribute('data-dragging', '');
    setEditing(true);
  });
  handle.addEventListener('pointermove', (event) => {
    if (event.pointerId === drag?.id) showTarget(movePointer(event));
  });
  handle.addEventListener('pointerup', (event) => {
    if (event.pointerId === drag?.id) finishDrag(true, event);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    handle.addEventListener(type, (event) => {
      if (event.pointerId === drag?.id) finishDrag(false);
    });
  }
  handle.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && drag) finishDrag(false);
    if (drag || !Object.hasOwn(arrows, event.key)) return;
    event.preventDefault();
    const [dx, dy] = arrows[event.key];
    const step = event.shiftKey ? 0.05 : 0.01;
    commitTarget(offset(geometry.x + dx * step, geometry.y + dy * step), 'Target moved');
  });

  radius.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    resizePointer = event.pointerId;
    radius.setPointerCapture(event.pointerId);
    setEditing(true);
  });
  radius.addEventListener('input', () => {
    showValue(radius, radius.valueAsNumber);
    showTarget({ ...geometry, radius: radius.valueAsNumber });
  });
  radius.addEventListener('change', () => {
    if (resizePointer === undefined) commitTarget({ ...geometry, radius: radius.valueAsNumber }, 'Target radius changed');
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    radius.addEventListener(type, (event) => {
      if (event.pointerId !== resizePointer) return;
      resizePointer = undefined;
      const r = type === 'pointerup' ? radius.valueAsNumber : geometry.radius;
      commitTarget({ ...geometry, radius: r }, 'Target radius changed');
      setEditing(false);
    });
  }

  for (const name of ['boost', 'halfLife']) {
    const input = panel.querySelector(`[data-target-setting="${name}"]`);
    input.addEventListener('input', () => {
      const value = input.valueAsNumber;
      showValue(input, value);
      send({ type: 'target-settings', changes: { [name]: value }, label: `${name === 'boost' ? 'Secretion boost' : 'Boost half-life'} changed` });
    });
    showValue(input, TARGET_DEFAULTS[name]);
  }
  commitTarget(geometry, 'Target moved');

  function drawChart() {
    if (hitRate) drawHitRate(chart, hitRate);
  }
  const resize = new ResizeObserver(drawChart);
  resize.observe(chart);

  return {
    updateResetRate(value) {
      resetRate = value;
      hint.hidden = isReachable(geometry, resetRate);
    },
    update(frame) {
      const { multiplier, contacts } = frame.reinforcement;
      boost.textContent = `${multiplier.toFixed(2)}×`;
      if (contacts !== contactCount) {
        flash?.cancel();
        if (contacts > contactCount && !drag) {
          flash = handle.animate([ { backgroundColor: '#ffd66b' }, { backgroundColor: 'rgba(255, 214, 107, 0)' } ],
            { duration: reducedMotion.matches ? 150 : 420, easing: 'ease-out' });
        }
        contactCount = contacts;
      }
      if (!frame.hitRate) return;
      hitRate = frame.hitRate;
      const latestChange = hitRate.samples.findLast((sample) => sample.change);
      shownRate.textContent = hitRate.rate === null ? '—' : number.format(hitRate.rate);
      count.textContent = hitRate.count;
      filling.hidden = !hitRate.filling;
      change.hidden = !latestChange;
      change.textContent = latestChange ? `${latestChange.change} at ${number.format(latestChange.time)}` : '';
      drawChart();
    },
    disconnect: () => resize.disconnect(),
  };
}

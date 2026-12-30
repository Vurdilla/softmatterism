import { defaultCollectiveTarget, fitTarget, MAX_TARGET_RADIUS, MIN_TARGET_RADIUS, TARGET_MARGIN } from './collective-target-model.mjs';
import { HIT_RATE_WINDOW } from './target-hit-rate.mjs';
import { attachTargetDrag, drawTargetSeries, flashTarget, targetHandle } from './target-reinforcement.mjs';

export const collectiveTargetOverlay = `<div class="collective-target-rings" aria-hidden="true"></div>${targetHandle}`;

export const collectiveTargetCharts = `<div class="collective-target-charts">
  <section class="trail-hit-rate" aria-labelledby="collective-hits-heading">
    <div class="trail-hit-heading"><h2 id="collective-hits-heading">Target hit rate</h2></div>
    <canvas class="trail-hit-chart" data-target-rate-chart role="img" aria-label="Entries per simulation time unit over time"></canvas>
    <div class="trail-hit-summary">
      <span>Rate <strong data-target-rate>—</strong></span>
      <span>Hits <strong data-target-hits>0</strong></span>
      <span data-target-window></span>
    </div>
    <p class="trail-hit-key" data-target-change hidden></p>
  </section>
  <section class="trail-hit-rate" aria-labelledby="collective-nearby-heading">
    <div class="trail-hit-heading"><h2 id="collective-nearby-heading">Particles around target</h2></div>
    <canvas class="trail-hit-chart" data-target-count-chart role="img" aria-label="Number of particles around the target over time"></canvas>
    <div class="trail-hit-summary">
      <span>Particles <strong data-target-count>0</strong></span>
      <span>Within radius <strong data-target-distance></strong></span>
    </div>
  </section>
</div>`;

export function collectiveTargetInputs(slider) {
  return `<p id="trail-target-help">Drag the target or use the arrow keys when it is focused. The dashed circle marks the counting radius.</p>
  ${[
    ['radius', 'Target radius', MIN_TARGET_RADIUS, MAX_TARGET_RADIUS, 0.001],
    ['boost', 'Secretion boost', 1, 100, 1],
    ['halfLife', 'Boost half-life', 0.05, 5, 0.05],
  ].map(([key, label, min, max, step]) => slider(`target-${key}`, label,
    `<input id="collective-target-${key}" data-target-setting="${key}" type="range" min="${min}" max="${max}" step="${step}">`,
    min, max)).join('')}`;
}

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 3 });
const countSeries = { value: (point) => point.count, axis: 'Particles', breakOnChange: true,
  yAxis: { max: 65, ticks: [0, 16, 32, 48, 64] } };

export function attachCollectiveTarget(panel, side, send, setEditing) {
  const arena = panel.querySelector('.trail-arena');
  const handle = arena.querySelector('.trail-target');
  const rings = arena.querySelector('.collective-target-rings');
  const rateChart = panel.querySelector('[data-target-rate-chart]');
  const countChart = panel.querySelector('[data-target-count-chart]');
  const rateValue = panel.querySelector('[data-target-rate]');
  const hitCount = panel.querySelector('[data-target-hits]');
  const windowLabel = panel.querySelector('[data-target-window]');
  const countValue = panel.querySelector('[data-target-count]');
  const distance = panel.querySelector('[data-target-distance]');
  const changeLabel = panel.querySelector('[data-target-change]');
  const inputs = panel.querySelectorAll('[data-target-setting]');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let settings = defaultCollectiveTarget(side);
  let lastContacts = 0;
  let flash;

  // Periodic copies keep the counting circle visible where it crosses an edge.
  for (const dx of [-100, 0, 100]) {
    for (const dy of [-100, 0, 100]) {
      const ring = document.createElement('span');
      ring.style.setProperty('--ring-x', `${dx}%`);
      ring.style.setProperty('--ring-y', `${dy}%`);
      rings.append(ring);
    }
  }

  function showTarget({ x, y, radius }) {
    const left = `${x / side * 100}%`;
    const top = `${(1 - y / side) * 100}%`;
    const countRadius = radius + TARGET_MARGIN;
    handle.style.left = left;
    handle.style.top = top;
    handle.style.setProperty('--target-diameter', `${2 * radius / side * 100}%`);
    rings.style.setProperty('--target-x', left);
    rings.style.setProperty('--target-y', top);
    rings.style.setProperty('--count-diameter', `${2 * countRadius / side * 100}%`);
  }

  function showPosition() {
    showTarget(settings);
    handle.setAttribute('aria-label', `Target at ${number.format(settings.x)} horizontal and ${number.format(settings.y)} vertical`);
  }

  function commit(next, label) {
    const changes = {};
    for (const key of Object.keys(next)) {
      if (next[key] !== settings[key]) changes[key] = next[key];
    }
    settings = next;
    showPosition();
    if (Object.keys(changes).length) send({ type: 'target-settings', changes, label });
  }

  attachTargetDrag(handle, {
    offset(dx, dy, scale = side / arena.clientWidth) {
      return fitTarget({ ...settings, x: settings.x + dx * scale, y: settings.y - dy * scale }, side);
    },
    preview: showTarget,
    commit: (next) => commit(next, 'Target moved'),
    setEditing,
  });

  function showValue(input) {
    const key = input.dataset.targetSetting;
    const text = number.format(input.valueAsNumber) + (key === 'boost' ? '×' : '');
    input.setAttribute('aria-valuetext', text);
    panel.querySelector(`[data-value="target-${key}"]`).textContent = text;
  }

  for (const input of inputs) {
    const key = input.dataset.targetSetting;
    const labels = { radius: 'Target radius changed', boost: 'Secretion boost changed', halfLife: 'Boost half-life changed' };
    input.value = settings[key];
    showValue(input);
    input.addEventListener('input', () => {
      showValue(input);
      if (key === 'radius') showTarget(fitTarget({ ...settings, radius: input.valueAsNumber }, side));
    });
    input.addEventListener('change', () => {
      commit(fitTarget({ ...settings, [key]: input.valueAsNumber }, side), labels[key]);
    });
  }
  showPosition();

  return {
    setBoostSettings({ boost, halfLife }) {
      if (boost === settings.boost && halfLife === settings.halfLife) return false;
      settings = { ...settings, boost, halfLife };
      for (const input of inputs) {
        const key = input.dataset.targetSetting;
        if (key === 'radius') continue;
        input.value = settings[key];
        showValue(input);
      }
      return true;
    },
    restart(nextSide) {
      if (nextSide !== side) {
        const scale = nextSide / side;
        settings = fitTarget({ ...settings, x: settings.x * scale, y: settings.y * scale }, nextSide);
      }
      side = nextSide;
      showPosition();
      lastContacts = 0;
      flash?.cancel();
      return settings;
    },
    update({ contacts, hitRate, nearby }) {
      if (contacts > lastContacts && !handle.hasAttribute('data-dragging')) {
        flash?.cancel();
        flash = flashTarget(handle, reducedMotion);
      }
      lastContacts = contacts;
      rateValue.textContent = hitRate.rate === null ? '—' : number.format(hitRate.rate);
      hitCount.textContent = hitRate.count;
      windowLabel.textContent = `${HIT_RATE_WINDOW} time units${hitRate.filling ? ' · filling' : ''}`;
      countValue.textContent = nearby.count;
      distance.textContent = number.format(settings.radius + TARGET_MARGIN);
      const latestChange = hitRate.samples.findLast((sample) => sample.change);
      changeLabel.hidden = !latestChange;
      changeLabel.textContent = latestChange ? `${latestChange.change} at ${number.format(latestChange.time)}` : '';
      drawTargetSeries(rateChart, hitRate);
      drawTargetSeries(countChart, nearby, countSeries);
    },
  };
}

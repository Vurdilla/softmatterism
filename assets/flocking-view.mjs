import { playbackControls, updatePlaybackSpeed } from './chemical-trail-controls.mjs';
import { drawParticles } from './collective-chemotaxis-view.mjs';
import { BOX_SIDES, PARTICLE_COUNTS } from './flocking-model.mjs';

const playbackRates = { slow: 0.1, normal: 0.35, fast: 0.7, ultra: 1.4 };
const boxLabel = (side) => `${side} × ${side}`;
export const baseControls = [
  { name: 'side', label: 'Box size', options: BOX_SIDES, format: boxLabel },
  { name: 'count', label: 'Number of particles N', options: PARTICLE_COUNTS },
  { name: 'propulsion', label: 'Propulsion speed v<sub>0</sub>', min: 0, max: 2, step: 0.01 },
  { name: 'diffusion', label: 'Rotational diffusion D<sub>R</sub>', min: 0, max: 5, step: 0.01 },
];

function slider({ name, label, options, format = String, min = 0, max = options?.length - 1, step = 1 }, id, initial) {
  const value = options ? options.indexOf(initial) : initial;
  const input = `<input id="${id}-${name}" type="range" min="${min}" max="${max}" step="${step}" value="${value}">`;
  return `<div class="trail-control${name === 'side' ? ' collective-box' : ''}">
    <label for="${id}-${name}">${label}</label>
    <span class="trail-value" data-value="${name}" aria-hidden="true"></span>
    ${name === 'side' ? `${input}<div class="trail-range" aria-hidden="true">${options.map((side) => `<span>${format(side)}</span>`).join('')}</div>` :
    `<div class="trail-slider"><span aria-hidden="true">${options?.[0] ?? min}</span>${input}<span aria-hidden="true">${options?.at(-1) ?? max}</span></div>`}
  </div>`;
}

export function mountParticleDemo(stage, model, { id, controls, stepTime, rates = playbackRates, starts, presets = [] }) {
  const panel = document.createElement('div');
  panel.className = 'chemical-trail chemical-trail--compact';
  const readout = '<div class="trail-readout"><span>Simulation time <strong data-time>0.00</strong></span></div>';
  panel.innerHTML = `
    <figure class="trail-figure">
      ${playbackControls(`${id}-speed`, 'Normal', readout, true)}
      <div class="trail-arena">
        <canvas role="img" aria-label="Active Brownian particles in a periodic square" aria-describedby="${id}-caption"></canvas>
      </div>
      <figcaption id="${id}-caption">Arrows show each particle’s active heading. Opposite edges of the box are connected.</figcaption>
    </figure>
    <section class="trail-controls" aria-label="Model settings">
      <h2>Model settings</h2>
      ${starts ? `<fieldset class="collective-options"><legend>Initial arrangement</legend>
        <div class="collective-starts">${starts.map((start) => `<button type="button" class="button secondary" data-start="${start}" aria-pressed="${model.start === start}">${start}</button>`).join('')}</div>
      </fieldset>` : ''}
      ${presets.length ? `<fieldset class="collective-options"><legend>Interaction presets</legend>
        <div class="collective-starts">${presets.map(({ label }, index) => `<button type="button" class="button secondary" data-interaction-preset="${index}">${label}</button>`).join('')}</div>
      </fieldset>` : ''}
      ${controls.map((control) => slider(control, id, model.parameters[control.name])).join('')}
      <div class="trail-actions"><button type="button" class="button primary" data-reset>Reset</button></div>
    </section>`;

  const canvas = panel.querySelector('canvas');
  const context = canvas.getContext('2d');
  if (!context) return;
  const time = panel.querySelector('[data-time]');
  const playback = panel.querySelector(`#${id}-speed`);
  const currentSpeed = panel.querySelector('[data-speed-current]');
  const run = panel.querySelector('[data-playback]');
  let running = false;
  let previousFrame;
  let credit = 0;
  let rate = rates.normal;
  let animation;

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const density = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(width * density);
    const pixelHeight = Math.round(height * density);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const { side, count } = model.parameters;
    context.setTransform(pixelWidth / width, 0, 0, pixelHeight / width, 0, 0);
    context.clearRect(0, 0, width, width);
    drawParticles(context, width, {
      side,
      x: model.x.subarray(0, count),
      y: model.y.subarray(0, count),
      velocityX: model.headingX,
      velocityY: model.headingY,
    });
    time.textContent = (model.steps * stepTime).toFixed(2);
  }

  function tick(now) {
    animation = undefined;
    if (!running) return;
    if (previousFrame !== undefined) {
      const maxCredit = Math.max(120, 0.05 * rate / stepTime);
      credit = Math.min(credit + Math.min((now - previousFrame) / 1000, 0.05) * rate / stepTime, maxCredit);
      // Give the browser time to draw and respond to controls at high density.
      const deadline = performance.now() + 8;
      while (credit >= 1 && performance.now() < deadline) {
        model.step();
        credit--;
      }
    }
    previousFrame = now;
    draw();
    animation = requestAnimationFrame(tick);
  }

  run.addEventListener('click', () => {
    running = !running;
    run.setAttribute('aria-label', running ? 'Pause' : 'Play');
    run.toggleAttribute('data-playing', running);
    if (running) {
      animation = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(animation);
      previousFrame = undefined;
      credit = 0;
    }
  });
  playback.addEventListener('input', () => {
    rate = rates[updatePlaybackSpeed(playback, currentSpeed)];
    credit = 0;
  });

  const inputs = new Map();
  for (const { name, options, format = String } of controls) {
    const input = panel.querySelector(`#${id}-${name}`);
    const display = panel.querySelector(`[data-value="${name}"]`);
    function applyValue() {
      const value = options ? options[input.valueAsNumber] : input.valueAsNumber;
      display.textContent = format(value);
      input.setAttribute('aria-valuetext', name === 'side' ? `${value} by ${value}` : format(value));
      model.configure(name, value);
    }
    applyValue();
    inputs.set(name, (value) => {
      input.value = options ? options.indexOf(value) : value;
      applyValue();
    });
    input.addEventListener('input', () => {
      applyValue();
      if (!running) draw();
    });
  }

  function reset() {
    model.reset();
    previousFrame = undefined;
    credit = 0;
    draw();
  }
  panel.querySelector('[data-reset]').addEventListener('click', reset);
  const startButtons = panel.querySelectorAll('[data-start]');
  for (const button of startButtons) {
    button.addEventListener('click', () => {
      model.start = button.dataset.start;
      for (const option of startButtons) option.setAttribute('aria-pressed', String(option === button));
      reset();
    });
  }
  for (const button of panel.querySelectorAll('[data-interaction-preset]')) {
    button.addEventListener('click', () => {
      for (const [name, value] of Object.entries(presets[button.dataset.interactionPreset].values)) {
        inputs.get(name)(value);
      }
      if (!running) draw();
    });
  }

  stage.replaceChildren(panel);
  new ResizeObserver(draw).observe(canvas);
  draw();
}


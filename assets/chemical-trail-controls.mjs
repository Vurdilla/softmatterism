import { SENSITIVITIES } from './chemical-trail-model.mjs';

const SPEEDS = ['Slow', 'Normal', 'Fast', 'Ultra'];
const MAX_SENSITIVITY = 2;

export function playbackControls(id, startingSpeed, readout, compact) {
  return `<div class="trail-playback">
    <button class="button primary" type="button" aria-label="Play" data-playback></button>
    <div class="trail-speed">
      <label for="${id}">Simulation speed</label>
      <input id="${id}" type="range" min="0" max="${SPEEDS.length - 1}" step="1" value="${SPEEDS.indexOf(startingSpeed)}" aria-valuetext="${startingSpeed}">
      <div class="trail-range" aria-hidden="true">${SPEEDS.map((name) => `<span>${name}</span>`).join('')}</div>
      ${compact ? `<p class="trail-speed-current" aria-hidden="true" data-speed-current>${startingSpeed}</p>` : ''}
    </div>
    ${readout}
  </div>`;
}

export function updatePlaybackSpeed(input, currentSpeed) {
  const speed = SPEEDS[input.valueAsNumber];
  input.setAttribute('aria-valuetext', speed);
  if (currentSpeed) currentSpeed.textContent = speed;
  return speed.toLowerCase();
}

export function sensitivityInput(id, sensitivities = SENSITIVITIES) {
  return `<input id="${id}" data-parameter="sensitivity" type="range" min="0" max="${MAX_SENSITIVITY * sensitivities.translation}" step="0.0001">`;
}

export function updateSensitivity(input, display, sensitivities = SENSITIVITIES) {
  const rawValue = input.valueAsNumber;
  const sensitivity = rawValue / sensitivities.translation;
  const translation = rawValue.toFixed(5);
  const rotation = (sensitivity * sensitivities.rotation).toFixed(4);
  display.innerHTML = `χ<sub>T</sub> ${translation} · χ<sub>R</sub> ${rotation}`;
  input.setAttribute('aria-valuetext', `Translational sensitivity ${translation}. Rotational sensitivity ${rotation}.`);
  return sensitivity;
}

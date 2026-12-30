import { baseControls, mountParticleDemo } from './flocking-view.mjs';
import { DEFAULTS, NegiWinklerGompperModel, STEP_TIME } from './negi-winkler-gompper-model.mjs';

const controls = [
  ...baseControls.map((control) => control.name === 'propulsion' ? { ...control, max: 0.25, step: 0.0025 } : control),
  { name: 'translation', label: 'Translational diffusion D<sub>T</sub>', min: 0, max: 0.000075, step: 0.0000025 },
  { name: 'visionAngle', label: 'Vision half-angle', min: 0, max: 180, step: 1, format: (value) => `${value}°` },
  { name: 'visionLength', label: 'Visual decay length R<sub>0</sub>', min: 0.005, max: 0.1, step: 0.001 },
  { name: 'alignmentRadius', label: 'Polar alignment radius 2R<sub>c</sub>', min: 0, max: 0.2, step: 0.0025 },
  { name: 'vision', label: 'Visual turning Ω<sub>v</sub>', min: 0, max: 75, step: 0.5 },
  { name: 'alignment', label: 'Polar alignment Ω<sub>a</sub>', min: 0, max: 250, step: 1 },
];

const { side, count, ...wormParameters } = DEFAULTS;
const presets = [
  { label: 'Worm-like swarms', values: wormParameters },
  { label: 'Vision only', values: { ...wormParameters, visionAngle: 36, alignment: 0 } },
  { label: 'Alignment only', values: { ...wormParameters, vision: 0 } },
  { label: 'Compact groups', values: { ...wormParameters, propulsion: 0.0125, visionAngle: 120, alignment: 6 } },
];

const stage = document.querySelector('[data-demo-engine]');
if (stage) mountParticleDemo(stage, new NegiWinklerGompperModel(), {
  id: 'nwg', controls, stepTime: STEP_TIME, starts: ['Clustered', 'Random'], presets,
  rates: { slow: 0.12, normal: 0.35, fast: 0.6, ultra: 1.2 },
});

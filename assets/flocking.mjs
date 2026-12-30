import { FlockingModel, STEP_TIME } from './flocking-model.mjs';
import { baseControls, mountParticleDemo } from './flocking-view.mjs';

const controls = [
  ...baseControls,
  { name: 'perception', label: 'Perception radius r<sub>p</sub>', min: 0, max: 0.5, step: 0.005 },
  { name: 'alignment', label: 'Alignment amplitude A', min: 0, max: 20, step: 0.1 },
];

const stage = document.querySelector('[data-demo-engine]');
if (stage) mountParticleDemo(stage, new FlockingModel(), { id: 'flocking', controls, stepTime: STEP_TIME });

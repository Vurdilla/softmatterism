import { createRandom } from './chemical-trail-random.mjs';

export const checkpoint = 1 / 120;

export function startingDistances(cv) {
  return [-1, -.5, -.5, .5, .5, 1].map((offset) => 1 + Math.SQRT2 * cv * offset);
}

export function freshSeed() {
  return crypto.getRandomValues(new BigUint64Array(1))[0];
}

function normal(random) {
  const radius = Math.sqrt(-2 * Math.log(1 - random()));
  return radius * Math.cos(2 * Math.PI * random());
}

export function excursion(distance, rate, random) {
  const z = normal(random);
  const hit = distance * distance / (2 * z * z);
  const reset = rate === 0 ? Infinity : -Math.log(1 - random()) / rate;
  return { hit, duration: Math.min(hit, reset), arrives: hit <= reset };
}

function beginExcursion(walker, time, rate) {
  walker.excursion = excursion(walker.home, rate, walker.eventRandom);
  walker.start = time;
  walker.sampleTime = time;
  walker.bridge = [walker.home, 0, 0];
  walker.position = walker.home;
}

// A Brownian first-passage path conditioned on its hit time is the radial
// part of a three-dimensional Brownian bridge to the origin.
function sampleBridge(walker, time) {
  const elapsed = time - walker.sampleTime;
  if (elapsed <= 0) return;
  const remaining = walker.excursion.hit - (walker.sampleTime - walker.start);
  const fraction = Math.max(0, 1 - elapsed / remaining);
  const sigma = Math.sqrt(2 * elapsed * fraction);
  walker.bridge = walker.bridge.map((coordinate) =>
    fraction * coordinate + sigma * normal(walker.pathRandom));
  walker.position = Math.hypot(...walker.bridge);
  walker.sampleTime = time;
}

export class ArrivalTrial {
  constructor({ rate, cv, seed }) {
    this.seed = BigInt(seed);
    this.rate = rate;
    this.time = 0;
    this.steps = 0;
    this.arrivals = [];
    this.walkers = startingDistances(cv).map((home, index) => {
      const walker = {
        id: index + 1, home, arrival: null, resetCount: 0, lastReset: null,
        eventRandom: createRandom(this.seed + BigInt(2 * index + 1)),
        pathRandom: createRandom(this.seed + BigInt(2 * index + 2)),
      };
      beginExcursion(walker, 0, rate);
      return walker;
    });
  }

  get finished() { return this.arrivals.length === this.walkers.length; }

  step() {
    if (this.finished) return;
    const end = (++this.steps) * checkpoint;
    for (const walker of this.walkers) {
      if (walker.arrival !== null) continue;
      while (walker.start + walker.excursion.duration <= end) {
        const eventTime = walker.start + walker.excursion.duration;
        if (walker.excursion.arrives) {
          walker.arrival = eventTime;
          walker.position = 0;
          this.arrivals.push({ id: walker.id, time: eventTime });
          break;
        }
        sampleBridge(walker, eventTime);
        walker.lastReset = { time: eventTime, from: walker.position };
        walker.resetCount++;
        beginExcursion(walker, eventTime, this.rate);
      }
      if (walker.arrival === null) sampleBridge(walker, end);
    }
    this.arrivals.sort((a, b) => a.time - b.time || a.id - b.id);
    this.time = this.finished ? this.arrivals.at(-1).time : end;
  }
}

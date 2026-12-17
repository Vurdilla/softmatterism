export const HIT_RATE_WINDOW = 50;
const SAMPLE_INTERVAL = 0.5;
const MAX_SAMPLES = 1800;

export function trailingRate(arrivals, start, time, window) {
  const duration = Math.min(window, time - start);
  const cutoff = Math.max(start, time - window);
  const count = arrivals.filter((arrival) => arrival > cutoff && arrival <= time).length;
  return { count, rate: duration > 0 ? count / duration : null, filling: time - start < window };
}

export class HitRateHistory {
  constructor(window) {
    this.window = window;
    this.start = 0;
    this.nextSample = SAMPLE_INTERVAL;
    this.arrivals = [];
    this.samples = [{ time: 0, rate: null }];
  }

  arrival(time) {
    this.advance(time, false);
    this.arrivals.push(time);
  }

  advance(time, inclusive = true) {
    while (this.nextSample < time || (inclusive && this.nextSample === time)) {
      this.save(this.nextSample);
      this.nextSample += SAMPLE_INTERVAL;
    }
    this.arrivals = this.arrivals.filter((arrival) => arrival > time - this.window);
  }

  save(time, change) {
    const { rate } = trailingRate(this.arrivals, this.start, time, this.window);
    this.samples.push({ time, rate, change });
    if (this.samples.length > MAX_SAMPLES) this.samples.splice(0, Math.floor(MAX_SAMPLES / 10));
  }

  change(time, label) {
    this.advance(time);
    if (time > this.start) this.save(time);
    this.start = time;
    this.arrivals = [];
    this.nextSample = time + SAMPLE_INTERVAL;
    this.save(time, label);
  }

  snapshot(time) {
    this.advance(time);
    const current = trailingRate(this.arrivals, this.start, time, this.window);
    return { ...current, time, samples: this.samples };
  }
}

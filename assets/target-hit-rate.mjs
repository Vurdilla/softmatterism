export const HIT_RATE_WINDOW = 50;
export const TARGET_PLOT_WINDOW = 10000;
export const TARGET_RATE_WINDOWS = Object.freeze({ slow: 10, normal: 10, fast: 50, ultra: 200 });
export const TARGET_SAMPLE_INTERVAL = 0.5;
export const MAX_TARGET_SAMPLES = 1800;

export function trailingRate(arrivals, start, time, window) {
  const duration = Math.min(window, time - start);
  const cutoff = Math.max(start, time - window);
  const count = arrivals.filter((arrival) => arrival > cutoff && arrival <= time).length;
  return { count, rate: duration > 0 ? count / duration : null, filling: time - start < window };
}

export class HitRateHistory {
  constructor(window, { plotWindow, retentionWindow = window } = {}) {
    this.window = window;
    this.plotWindow = plotWindow;
    this.retentionWindow = retentionWindow;
    this.start = 0;
    this.nextSample = TARGET_SAMPLE_INTERVAL;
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
      this.nextSample += TARGET_SAMPLE_INTERVAL;
    }
    this.arrivals = this.arrivals.filter((arrival) => arrival > time - this.retentionWindow);
    if (this.plotWindow !== undefined) {
      let expired = 0;
      while (expired < this.samples.length && this.samples[expired].time < time - this.plotWindow) expired++;
      if (expired) this.samples.splice(0, expired);
    }
  }

  save(time, change) {
    const { rate } = trailingRate(this.arrivals, this.start, time, this.window);
    this.samples.push({ time, rate, change });
    if (this.plotWindow === undefined && this.samples.length > MAX_TARGET_SAMPLES) {
      this.samples.splice(0, Math.floor(MAX_TARGET_SAMPLES / 10));
    }
  }

  setWindow(window, time) {
    if (window === this.window) return;
    this.advance(time);
    if (this.samples.at(-1)?.time !== time) this.save(time);
    this.window = window;
    this.save(time);
  }

  change(time, label) {
    this.advance(time);
    if (time > this.start) this.save(time);
    this.start = time;
    this.arrivals = [];
    this.nextSample = time + TARGET_SAMPLE_INTERVAL;
    this.save(time, label);
  }

  snapshot(time) {
    this.advance(time);
    const current = trailingRate(this.arrivals, this.start, time, this.window);
    return { ...current, time, samples: this.samples };
  }
}

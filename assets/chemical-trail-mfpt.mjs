import { ARENA_SIZE } from './chemical-trail-model.mjs';

const CELL_SIZE = 0.01;
const UNVISITED = -1;
const CORNER_TOLERANCE = 1e-12;
export const MFPT_TICKS = [1, 10, 100, 1000, 10000];
export const RADIAL_MAX = 1.2;
const RADIAL_BIN_COUNT = Math.round(RADIAL_MAX / CELL_SIZE);
const MIN_TIME = MFPT_TICKS[0];
const MAX_TIME = MFPT_TICKS.at(-1);
const LOG_MIN = Math.log10(MIN_TIME);
const LOG_RANGE = Math.log10(MAX_TIME) - LOG_MIN;

// CC0 viridis color samples by Nathaniel J. Smith, Stefan van der Walt and Eric Firing.
// RGB bytes as distributed by d3-scale-chromatic.
const viridis = `
44015444025645045745055946075a46085c460a5d460b5e470d60470e61471063471164471365481467481668481769
48186a481a6c481b6d481c6e481d6f481f70482071482173482374482475482576482677482878482979472a7a472c7a
472d7b472e7c472f7d46307e46327e46337f463480453581453781453882443983443a83443b84433d84433e85423f85
4240864241864142874144874045884046883f47883f48893e49893e4a893e4c8a3d4d8a3d4e8a3c4f8a3c508b3b518b
3b528b3a538b3a548c39558c39568c38588c38598c375a8c375b8d365c8d365d8d355e8d355f8d34608d34618d33628d
33638d32648e32658e31668e31678e31688e30698e306a8e2f6b8e2f6c8e2e6d8e2e6e8e2e6f8e2d708e2d718e2c718e
2c728e2c738e2b748e2b758e2a768e2a778e2a788e29798e297a8e297b8e287c8e287d8e277e8e277f8e27808e26818e
26828e26828e25838e25848e25858e24868e24878e23888e23898e238a8d228b8d228c8d228d8d218e8d218f8d21908d
21918c20928c20928c20938c1f948c1f958b1f968b1f978b1f988b1f998a1f9a8a1e9b8a1e9c891e9d891f9e891f9f88
1fa0881fa1881fa1871fa28720a38620a48621a58521a68522a78522a88423a98324aa8325ab8225ac8226ad8127ad81
28ae8029af7f2ab07f2cb17e2db27d2eb37c2fb47c31b57b32b67a34b67935b77937b87838b9773aba763bbb753dbc74
3fbc7340bd7242be7144bf7046c06f48c16e4ac16d4cc26c4ec36b50c46a52c56954c56856c66758c7655ac8645cc863
5ec96260ca6063cb5f65cb5e67cc5c69cd5b6ccd5a6ece5870cf5773d05675d05477d1537ad1517cd2507fd34e81d34d
84d44b86d54989d5488bd6468ed64590d74393d74195d84098d83e9bd93c9dd93ba0da39a2da37a5db36a8db34aadc32
addc30b0dd2fb2dd2db5de2bb8de29bade28bddf26c0df25c2df23c5e021c8e020cae11fcde11dd0e11cd2e21bd5e21a
d8e219dae319dde318dfe318e2e418e5e419e7e419eae51aece51befe51cf1e51df4e61ef6e620f8e621fbe723fde725
`;
export const VIRIDIS_COLORS = viridis.replace(/\s/g, '').match(/.{6}/g).reverse();
const palette = new Uint32Array(VIRIDIS_COLORS.length);
const paletteBytes = new Uint8Array(palette.buffer);
for (const [index, color] of VIRIDIS_COLORS.entries()) {
  const rgb = Number.parseInt(color, 16);
  paletteBytes.set([rgb >>> 16, (rgb >>> 8) & 255, rgb & 255, 255], index * 4);
}

export class FirstPassageField {
  constructor() {
    this.size = Math.round(ARENA_SIZE / CELL_SIZE);
    this.times = new Float64Array(this.size ** 2).fill(UNVISITED);
    this.radialBins = new Uint16Array(this.times.length);
    this.binCounts = new Uint16Array(RADIAL_BIN_COUNT);
    this.visitedCounts = new Uint16Array(RADIAL_BIN_COUNT);
    this.visitedSums = new Float64Array(RADIAL_BIN_COUNT);
    const center = this.size / 2;
    for (let row = 0; row < this.size; row++) {
      for (let column = 0; column < this.size; column++) {
        const bin = Math.floor(Math.hypot(column + 0.5 - center, row + 0.5 - center));
        this.radialBins[row * this.size + column] = bin;
        if (bin < RADIAL_BIN_COUNT) this.binCounts[bin]++;
      }
    }
  }

  cell(coordinate) {
    return Math.min(this.size - 1, Math.max(0, Math.floor(coordinate / CELL_SIZE)));
  }

  restart(x, y, time) {
    this.times.fill(UNVISITED);
    this.visitedCounts.fill(0);
    this.visitedSums.fill(0);
    this.beginExcursion(x, y, time);
  }

  beginExcursion(x, y, time) {
    this.x = x;
    this.y = y;
    this.time = time;
    this.column = this.cell(x);
    this.row = this.cell(y);
    this.recordFirstVisit(this.column, this.row, time);
  }

  recordFirstVisit(column, row, time) {
    const index = row * this.size + column;
    if (this.times[index] !== UNVISITED) return;
    this.times[index] = time;
    const bin = this.radialBins[index];
    if (bin >= RADIAL_BIN_COUNT) return;
    this.visitedCounts[bin]++;
    this.visitedSums[bin] += time;
  }

  radialProfile(time) {
    const means = new Float64Array(RADIAL_BIN_COUNT).fill(NaN);
    const estimated = new Uint8Array(RADIAL_BIN_COUNT);
    for (let bin = 0; bin < RADIAL_BIN_COUNT; bin++) {
      const count = this.binCounts[bin];
      if (count === 0) continue;
      const unvisited = count - this.visitedCounts[bin];
      means[bin] = (this.visitedSums[bin] + unvisited * time) / count;
      estimated[bin] = Number(10 * unvisited > count);
    }
    return { means, estimated };
  }

  advance(x, y, time) {
    let { column, row } = this;
    const endColumn = this.cell(x);
    const endRow = this.cell(y);

    if (column !== endColumn || row !== endRow) {
      // Trace the physical segment through each crossed cell, interpolating entry times.
      const dx = x - this.x;
      const dy = y - this.y;
      const stepX = Math.sign(endColumn - column);
      const stepY = Math.sign(endRow - row);
      const strideX = CELL_SIZE / Math.abs(dx);
      const strideY = CELL_SIZE / Math.abs(dy);
      let nextX = stepX === 0 ? Infinity : ((column + (stepX > 0 ? 1 : 0)) * CELL_SIZE - this.x) / dx;
      let nextY = stepY === 0 ? Infinity : ((row + (stepY > 0 ? 1 : 0)) * CELL_SIZE - this.y) / dy;

      while (column !== endColumn || row !== endRow) {
        const entry = Math.min(nextX, nextY);
        if (nextX <= entry + CORNER_TOLERANCE) {
          column += stepX;
          nextX = column === endColumn ? Infinity : nextX + strideX;
        }
        if (nextY <= entry + CORNER_TOLERANCE) {
          row += stepY;
          nextY = row === endRow ? Infinity : nextY + strideY;
        }
        const fraction = Math.max(0, Math.min(1, entry));
        this.recordFirstVisit(column, row, this.time + fraction * (time - this.time));
      }
    }

    this.x = x;
    this.y = y;
    this.time = time;
    this.column = column;
    this.row = row;
  }

  render() {
    const pixels = new Uint32Array(this.times.length);
    for (let index = 0; index < pixels.length; index++) {
      const time = this.times[index];
      if (time === UNVISITED) {
        pixels[index] = 0xffffffff;
      } else {
        const clamped = Math.max(MIN_TIME, Math.min(MAX_TIME, time));
        const fraction = (Math.log10(clamped) - LOG_MIN) / LOG_RANGE;
        pixels[index] = palette[Math.round(fraction * (palette.length - 1))];
      }
    }
    return pixels.buffer;
  }
}

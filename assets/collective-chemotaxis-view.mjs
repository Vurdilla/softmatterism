export const HEATMAP_SIZE = 256;
export const VISUAL_SCALE = 0.05;
export const VISUAL_MAX = 64;
export const PARTICLE_RADIUS = 0.005;
const VISUAL_LOG_MAX = Math.log1p(VISUAL_MAX / VISUAL_SCALE);

const colors = [
  [252, 248, 239], [244, 216, 174], [224, 161, 112],
  [178, 102, 92], [111, 64, 80], [62, 36, 57],
];
const palette = new Uint32Array(512);
const bytes = new Uint8Array(palette.buffer);
for (let i = 0; i < palette.length; i++) {
  const level = (colors.length - 1) * i / (palette.length - 1);
  const color = colors[Math.floor(level)];
  const next = colors[Math.ceil(level)];
  bytes.set([...color.map((value, channel) => Math.round(value + (level % 1) * (next[channel] - value))), 255], i * 4);
}

export function concentrationLevel(concentration) {
  return Math.min(1, Math.log1p(concentration / VISUAL_SCALE) / VISUAL_LOG_MAX);
}

function rasterAxis(side, size, reversed) {
  const first = new Uint32Array(HEATMAP_SIZE);
  const next = new Uint32Array(HEATMAP_SIZE);
  const fraction = new Float64Array(HEATMAP_SIZE);
  const spacing = side / HEATMAP_SIZE;
  const dx = side / size;
  for (let i = 0; i < HEATMAP_SIZE; i++) {
    const position = (i + 0.5) * spacing;
    const coordinate = (reversed ? side - position : position) / dx - 0.5;
    const cell = Math.floor(coordinate);
    first[i] = (cell + size) % size;
    next[i] = (first[i] + 1) % size;
    fraction[i] = coordinate - cell;
  }
  return { first, next, fraction };
}

export function renderHeatmap(field, side, empty = false) {
  const pixels = new Uint32Array(HEATMAP_SIZE ** 2);
  if (empty) return pixels.fill(palette[0]).buffer;

  const { size, scale, values } = field;
  const x = rasterAxis(side, size, false);
  const y = rasterAxis(side, size, true);
  for (let row = 0; row < HEATMAP_SIZE; row++) {
    const top = y.first[row] * size;
    const bottom = y.next[row] * size;
    const fy = y.fraction[row];
    for (let column = 0; column < HEATMAP_SIZE; column++) {
      const left = x.first[column];
      const right = x.next[column];
      const fx = x.fraction[column];
      const topValue = values[top + left] + fx * (values[top + right] - values[top + left]);
      const bottomValue = values[bottom + left] + fx * (values[bottom + right] - values[bottom + left]);
      const concentration = scale * (topValue + fy * (bottomValue - topValue));
      pixels[row * HEATMAP_SIZE + column] = palette[Math.floor((palette.length - 1) * concentrationLevel(concentration))];
    }
  }
  return pixels.buffer;
}

export function drawParticles(context, width, { side, x, y, velocityX, velocityY }, showVelocities = true, physicalRadius) {
  const scale = width / side;
  const radius = physicalRadius === undefined ? Math.max(2, width / 190) : physicalRadius * scale;
  const arrowScale = Math.max(7, width / 43);
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.fillStyle = '#183b39';

  function drawParticle(cx, cy, dx, dy) {
    if (dx || dy) {
      const length = Math.hypot(dx, dy);
      const tx = cx + dx;
      const ty = cy + dy;
      const nx = dx / length;
      const ny = dy / length;
      const head = Math.min(arrowScale * 0.35, length * 0.55);
      context.beginPath();
      context.moveTo(cx, cy);
      context.lineTo(tx, ty);
      context.moveTo(tx - head * (nx + 0.55 * ny), ty - head * (ny - 0.55 * nx));
      context.lineTo(tx, ty);
      context.lineTo(tx - head * (nx - 0.55 * ny), ty - head * (ny + 0.55 * nx));
      context.lineWidth = 3;
      context.strokeStyle = '#fff8e8';
      context.stroke();
      context.lineWidth = 1.35;
      context.strokeStyle = '#183b39';
      context.stroke();
    }
    context.beginPath();
    context.arc(cx, cy, radius, 0, 2 * Math.PI);
    context.strokeStyle = '#fff8e8';
    if (physicalRadius === undefined) {
      context.lineWidth = 1.2;
      context.stroke();
      context.fill();
    } else {
      context.fill();
      // Keep the border within the specified physical radius.
      context.lineWidth = Math.min(1.2, radius / 3);
      context.beginPath();
      context.arc(cx, cy, radius - context.lineWidth / 2, 0, 2 * Math.PI);
      context.stroke();
    }
  }

  for (let i = 0; i < x.length; i++) {
    const cx = x[i] * scale;
    const cy = (side - y[i]) * scale;
    const dx = showVelocities ? velocityX[i] * arrowScale : 0;
    const dy = showVelocities ? -velocityY[i] * arrowScale : 0;
    const extent = Math.max(radius, showVelocities ? 0.6 * arrowScale : 0) + 2;
    const horizontal = [0];
    const vertical = [0];
    if (Math.min(cx, cx + dx) < extent) horizontal.push(width);
    if (Math.max(cx, cx + dx) > width - extent) horizontal.push(-width);
    if (Math.min(cy, cy + dy) < extent) vertical.push(width);
    if (Math.max(cy, cy + dy) > width - extent) vertical.push(-width);
    for (const offsetX of horizontal) {
      for (const offsetY of vertical) drawParticle(cx + offsetX, cy + offsetY, dx, dy);
    }
  }
}

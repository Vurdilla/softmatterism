import { RADIAL_MAX } from './chemical-trail-mfpt.mjs?v=5';

const tickText = new Intl.NumberFormat('en', { useGrouping: false });
const MIN_EXPONENT = 0;

export function drawRadialProfile(canvas, { means, estimated }) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const resolution = Math.min(2, devicePixelRatio);
  const pixelWidth = Math.round(width * resolution);
  const pixelHeight = Math.round(height * resolution);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  const context = canvas.getContext('2d');
  context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
  context.clearRect(0, 0, width, height);

  let peak = 0;
  for (const mean of means) {
    if (Number.isFinite(mean)) peak = Math.max(peak, mean);
  }
  const maxExponent = Math.max(4, Math.ceil(Math.log10(peak)));
  const displayMin = 10 ** MIN_EXPONENT;
  const left = 53;
  const right = width - 12;
  const top = 10;
  const bottom = height - 36;
  const xFor = (distance) => left + distance / RADIAL_MAX * (right - left);
  const yFor = (time) => bottom - (Math.log10(Math.max(displayMin, time)) - MIN_EXPONENT) /
    (maxExponent - MIN_EXPONENT) * (bottom - top);

  context.font = '11px system-ui, sans-serif';
  context.fillStyle = '#45474a';
  context.save();
  context.translate(10, (top + bottom) / 2);
  context.rotate(-Math.PI / 2);
  context.textAlign = 'center';
  context.fillText('Time', 0, 0);
  context.restore();
  context.textAlign = 'right';
  for (let exponent = MIN_EXPONENT; exponent <= maxExponent; exponent++) {
    const value = 10 ** exponent;
    const y = yFor(value);
    context.strokeStyle = exponent === MIN_EXPONENT ? '#88817c' : '#e1dcd7';
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(right, y);
    context.stroke();
    context.fillText(tickText.format(value), left - 6, y + 4);
  }

  context.textAlign = 'center';
  context.strokeStyle = '#88817c';
  for (let i = 0; i <= 4; i++) {
    const distance = i * RADIAL_MAX / 4;
    const x = xFor(distance);
    context.beginPath();
    context.moveTo(x, bottom);
    context.lineTo(x, bottom + 4);
    context.stroke();
    context.fillText(tickText.format(distance), x, bottom + 16);
  }
  context.fillText('r', (left + right) / 2, height - 4);

  const binWidth = RADIAL_MAX / means.length;
  for (const [unresolved, color] of [[1, '#d4bfbf'], [0, '#111315']]) {
    context.fillStyle = color;
    for (let bin = 0; bin < means.length; bin++) {
      if (estimated[bin] !== unresolved || !Number.isFinite(means[bin])) continue;
      const x = xFor((bin + 0.5) * binWidth);
      const y = yFor(means[bin]);
      context.beginPath();
      context.arc(x, y, 1.875, 0, 2 * Math.PI);
      context.fill();
    }
  }
}

// WebAssembly source for the compiled module below. Both the multiplication and
// addition use f64, followed by a single f32 rounding on the field store.
//
// (module
//   (import "env" "memory" (memory 1))
//   (func (export "add") (param $dest i32) (param $weights i32)
//       (param $end i32) (param $factor f64)
//     (block $done
//       (loop $next
//         (br_if $done (i32.ge_u (local.get $dest) (local.get $end)))
//         (f32.store (local.get $dest)
//           (f32.demote_f64
//             (f64.add (f64.promote_f32 (f32.load (local.get $dest)))
//               (f64.mul (f64.load (local.get $weights)) (local.get $factor)))))
//         (local.set $dest (i32.add (local.get $dest) (i32.const 4)))
//         (local.set $weights (i32.add (local.get $weights) (i32.const 8)))
//         (br $next)))))
const compiledKernel = 'AGFzbQEAAAABCAFgBH9/f3wAAg8BA2VudgZtZW1vcnkCAAEDAgEABwcBA2FkZAAACjYBNAACQANAIAAgAk8NASAAIAAqAgC7IAErAwAgA6KgtjgCACAAQQRqIQAgAUEIaiEBDAALCws=';

// The SIMD kernel updates four grid cells using two f64x2 pairs. It then
// handles a remaining pair and single cell without reading beyond the span.
// Its WAT source is collective-deposition-simd.wat.
const compiledSIMDKernel = 'AGFzbQEAAAABCAFgBH9/f3wAAg8BA2VudgZtZW1vcnkCAAEDAgEABwcBA2FkZAAACscBAcQBAQF7IAP9FCEEAkADQCAAQRBqIAJLDQEgACAA/V0CAP1fIAH9AAMAIAT98gH98AH9Xv1bAgAAIAAgAP1dAgj9XyAB/QADECAE/fIB/fAB/V79WwIIACAAQRBqIQAgAUEgaiEBDAALCwJAA0AgAEEIaiACSw0BIAAgAP1dAgD9XyAB/QADACAE/fIB/fAB/V79WwIAACAAQQhqIQAgAUEQaiEBDAALCyAAIAJJBEAgACAAKgIAuyABKwMAIAOioLY4AgALCw==';

// Exactly the same function bodies, with a shared memory import (1–1024 pages).
const sharedScalarKernel = 'AGFzbQEAAAABCAFgBH9/f3wAAhEBA2VudgZtZW1vcnkCAwGACAMCAQAHBwEDYWRkAAAKNgE0AAJAA0AgACACTw0BIAAgACoCALsgASsDACADoqC2OAIAIABBBGohACABQQhqIQEMAAsLCw==';
const sharedSIMDKernel = 'AGFzbQEAAAABCAFgBH9/f3wAAhEBA2VudgZtZW1vcnkCAwGACAMCAQAHBwEDYWRkAAAKxwEBxAEBAXsgA/0UIQQCQANAIABBEGogAksNASAAIAD9XQIA/V8gAf0AAwAgBP3yAf3wAf1e/VsCAAAgACAA/V0CCP1fIAH9AAMQIAT98gH98AH9Xv1bAggAIABBEGohACABQSBqIQEMAAsLAkADQCAAQQhqIAJLDQEgACAA/V0CAP1fIAH9AAMAIAT98gH98AH9Xv1bAgAAIABBCGohACABQRBqIQEMAAsLIAAgAkkEQCAAIAAqAgC7IAErAwAgA6KgtjgCAAsL';

function compile(encoded) {
  try {
    return new WebAssembly.Module(Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0)));
  } catch {
    // Fall back when the browser prohibits WebAssembly or lacks SIMD support.
    return undefined;
  }
}

const scalarModule = compile(compiledKernel);
const simdModule = compile(compiledSIMDKernel);
const sharedScalarModule = compile(sharedScalarKernel);
const sharedSIMDModule = compile(sharedSIMDKernel);

export function createSharedDepositionStorage(cellCount, weightCount, memory, lane = 0) {
  try {
    const base = Math.ceil(cellCount * Float32Array.BYTES_PER_ELEMENT / 8) * 8;
    const weightBytes = weightCount * Float64Array.BYTES_PER_ELEMENT;
    const pages = Math.ceil((base + 4 * weightBytes) / 65536);
    if (!memory) memory = new WebAssembly.Memory({ initial: pages, maximum: pages, shared: true });
    const weightsOffset = base + lane * weightBytes;
    const kernel = sharedSIMDModule ?? sharedScalarModule;
    let addSpan;
    if (kernel) addSpan = new WebAssembly.Instance(kernel, { env: { memory } }).exports.add;
    return {
      values: new Float32Array(memory.buffer, 0, cellCount),
      weights: new Float64Array(memory.buffer, weightsOffset, weightCount),
      weightsOffset,
      addSpan,
      sharedMemory: memory,
      depositionBackend: kernel === sharedSIMDModule && kernel ? 'WebAssembly SIMD' : kernel ? 'WebAssembly scalar' : 'JavaScript',
    };
  } catch {
    return undefined;
  }
}

export function createDepositionStorage(cellCount, weightCount, accelerated = true, simd = false) {
  const kernel = simd && simdModule ? simdModule : scalarModule;
  if (accelerated && kernel) {
    try {
      const weightsOffset = Math.ceil(cellCount * Float32Array.BYTES_PER_ELEMENT / 8) * 8;
      const bytes = weightsOffset + weightCount * Float64Array.BYTES_PER_ELEMENT;
      const memory = new WebAssembly.Memory({ initial: Math.ceil(bytes / 65536) });
      const instance = new WebAssembly.Instance(kernel, { env: { memory } });
      return {
        values: new Float32Array(memory.buffer, 0, cellCount),
        weights: new Float64Array(memory.buffer, weightsOffset, weightCount),
        weightsOffset,
        addSpan: instance.exports.add,
        depositionBackend: kernel === simdModule ? 'WebAssembly SIMD' : 'WebAssembly scalar',
      };
    } catch {
      // Ordinary typed arrays also work if WebAssembly memory cannot be allocated.
    }
  }
  return { values: new Float32Array(cellCount), weights: new Float64Array(weightCount), depositionBackend: 'JavaScript' };
}

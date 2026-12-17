// xoshiro256** by David Blackman and Sebastiano Vigna, with SplitMix64 for
// explicit seeds. The authors' reference implementations are public domain.
// https://prng.di.unimi.it/xoshiro256starstar.c
// https://prng.di.unimi.it/splitmix.c
const uint64 = (value) => BigInt.asUintN(64, value);

function rotateLeft(value, count) {
  return uint64(value << count) | (value >> (64n - count));
}

export function createRandom(seed) {
  const state = new BigUint64Array(4);
  if (seed === undefined) {
    do {
      globalThis.crypto.getRandomValues(state);
    } while (state.every((word) => word === 0n));
  } else {
    let word = uint64(BigInt(seed));
    for (let index = 0; index < state.length; index++) {
      word = uint64(word + 0x9e3779b97f4a7c15n);
      let mixed = uint64((word ^ (word >> 30n)) * 0xbf58476d1ce4e5b9n);
      mixed = uint64((mixed ^ (mixed >> 27n)) * 0x94d049bb133111ebn);
      state[index] = mixed ^ (mixed >> 31n);
    }
  }

  let [a, b, c, d] = state;
  return () => {
    const output = uint64(rotateLeft(uint64(b * 5n), 7n) * 9n);
    const shifted = uint64(b << 17n);
    c ^= a;
    d ^= b;
    b ^= c;
    a ^= d;
    c ^= shifted;
    d = rotateLeft(d, 45n);
    return Number(output >> 11n) * 2 ** -53;
  };
}

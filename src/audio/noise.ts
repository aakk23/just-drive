/**
 * Generates deterministic looping Web Audio noise buffers (zero external downloads).
 */
export function createLoopingNoiseBuffer(
  ctx: AudioContext,
  kind: 'white' | 'pink' | 'brown',
  durationSeconds = 3.0,
): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSeconds));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

  let seed = kind === 'brown' ? 9187 : kind === 'pink' ? 4219 : 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let ch = 0; ch < 2; ch += 1) {
    const out = buffer.getChannelData(ch);
    if (kind === 'white') {
      for (let i = 0; i < length; i += 1) {
        out[i] = rand();
      }
    } else if (kind === 'pink') {
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i += 1) {
        const white = rand();
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
      }
    } else {
      let last = 0;
      for (let i = 0; i < length; i += 1) {
        const white = rand();
        last = (last + 0.02 * white) / 1.02;
        out[i] = last * 3.1;
      }
    }
  }

  return buffer;
}

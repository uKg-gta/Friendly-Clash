import { Buffer } from 'node:buffer';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDirectory = dirname(fileURLToPath(import.meta.url));
const soundsDirectory = resolve(scriptsDirectory, '../assets/sounds');
const SAMPLE_RATE = 22050;

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function envExp(t, attack, decay) {
  if (t < 0) return 0;
  if (t < attack) return t / Math.max(attack, 1e-6);
  return Math.exp(-(t - attack) / Math.max(decay, 1e-6));
}

function encodeWav(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  const scale = peak > 1e-6 ? 0.88 / peak : 1;
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] * scale));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buffer;
}

function renderTone(durationSeconds, sampleFn) {
  const count = Math.floor(SAMPLE_RATE * durationSeconds);
  const out = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    out[i] = sampleFn(i / SAMPLE_RATE);
  }
  return out;
}

function buildSoundBuffers() {
  const rng = createRng(42);
  const twoPi = Math.PI * 2;

  const diceCount = Math.floor(SAMPLE_RATE * 0.34);
  const dice = new Float64Array(diceCount);
  const bounces = [
    [0.0, 1.0, 920],
    [0.065, 0.85, 1140],
    [0.125, 0.72, 1020],
    [0.185, 0.58, 1280],
    [0.245, 0.42, 980],
  ];
  for (const [start, amp, freq] of bounces) {
    const begin = Math.floor(start * SAMPLE_RATE);
    const end = Math.min(diceCount, Math.floor((start + 0.055) * SAMPLE_RATE));
    for (let i = begin; i < end; i += 1) {
      const t = i / SAMPLE_RATE - start;
      const e = envExp(t, 0.002, 0.014);
      const noise = (rng() * 2 - 1) * 0.45;
      const tone = Math.sin(twoPi * freq * t) * 0.5 + Math.sin(twoPi * freq * 1.62 * t) * 0.3;
      dice[i] += amp * e * (tone + noise);
    }
  }

  return {
    'ludo-dice-roll.wav': encodeWav(dice),
    'ludo-pawn-hop.wav': encodeWav(
      renderTone(
        0.12,
        (t) =>
          envExp(t, 0.003, 0.025) *
          (Math.sin(twoPi * (340 + 520 * Math.exp(-t / 0.03)) * t) * 0.75 +
            Math.sin(twoPi * 1120 * t) * 0.25 * Math.exp(-t / 0.012)),
      ),
    ),
    'ludo-capture.wav': encodeWav(
      renderTone(
        0.28,
        (t) =>
          envExp(t, 0.003, 0.085) *
          (Math.sin(twoPi * (480 * Math.exp(-t / 0.09) + 95) * t) * 0.75 +
            Math.sin(twoPi * 190 * t) * 0.35 * Math.exp(-t / 0.04) +
            (rng() * 2 - 1) * 0.35 * Math.exp(-t / 0.02)),
      ),
    ),
    'carrom-strike.wav': encodeWav(
      renderTone(
        0.16,
        (t) =>
          envExp(t, 0.001, 0.024) *
          (Math.sin(twoPi * 1480 * t) * 0.45 +
            Math.sin(twoPi * 2320 * t) * 0.35 +
            Math.sin(twoPi * 620 * t) * 0.3 +
            (rng() * 2 - 1) * 0.55 * Math.exp(-t / 0.009)),
      ),
    ),
    'carrom-pocket.wav': encodeWav(
      renderTone(0.24, (t) => {
        const dt = Math.max(0, t - 0.045);
        return (
          envExp(t, 0.002, 0.02) * (Math.sin(twoPi * 1180 * t) * 0.4 + (rng() * 2 - 1) * 0.25) +
          envExp(t - 0.045, 0.004, 0.055) * Math.sin(twoPi * (240 - 90 * Math.min(1, dt / 0.12)) * dt) * 0.85
        );
      }),
    ),
    'carrom-foul.wav': encodeWav(
      renderTone(0.28, (t) => {
        let s = 0;
        for (const [st, f] of [
          [0.0, 210],
          [0.11, 165],
        ]) {
          if (t >= st) {
            const dt = t - st;
            s += envExp(dt, 0.005, 0.055) * (Math.sin(twoPi * f * dt) * 0.7 + Math.sin(twoPi * f * 2 * dt) * 0.25);
          }
        }
        return s;
      }),
    ),
    'uno-card-play.wav': encodeWav(
      renderTone(
        0.13,
        (t) =>
          envExp(t, 0.002, 0.022) *
          ((rng() * 2 - 1) * 0.65 * Math.exp(-t / 0.015) +
            Math.sin(twoPi * (780 + 420 * Math.exp(-t / 0.018)) * t) * 0.5),
      ),
    ),
    'uno-card-draw.wav': encodeWav(
      renderTone(
        0.16,
        (t) => envExp(t, 0.018, 0.042) * ((rng() * 2 - 1) * 0.45 + Math.sin(twoPi * (420 + 680 * t) * t) * 0.25),
      ),
    ),
    'uno-action.wav': encodeWav(
      renderTone(0.26, (t) => {
        let s = 0;
        for (const [st, f] of [
          [0.0, 587.33],
          [0.085, 880.0],
        ]) {
          if (t >= st) {
            const dt = t - st;
            s += envExp(dt, 0.004, 0.07) * (Math.sin(twoPi * f * dt) * 0.7 + Math.sin(twoPi * f * 2 * dt) * 0.2);
          }
        }
        return s;
      }),
    ),
    'uno-shout.wav': encodeWav(
      renderTone(0.36, (t) => {
        let s = 0;
        for (const [st, f] of [
          [0.0, 523.25],
          [0.08, 659.25],
          [0.16, 1046.5],
        ]) {
          if (t >= st) {
            const dt = t - st;
            s += envExp(dt, 0.004, 0.095) * (Math.sin(twoPi * f * dt) * 0.72 + Math.sin(twoPi * f * 2 * dt) * 0.22);
          }
        }
        return s;
      }),
    ),
    'card-flip.wav': encodeWav(
      renderTone(
        0.18,
        (t) =>
          envExp(t, 0.012, 0.045) *
          ((rng() * 2 - 1) * 0.32 * Math.exp(-t / 0.03) +
            Math.sin(twoPi * (380 + 260 * Math.sin(Math.min(1, t / 0.14) * Math.PI)) * t) * 0.45),
      ),
    ),
    'chime-positive.wav': encodeWav(
      renderTone(
        0.28,
        (t) =>
          envExp(t, 0.004, 0.11) * Math.sin(twoPi * 783.99 * t) * 0.55 +
          envExp(t - 0.06, 0.004, 0.12) * Math.sin(twoPi * 1174.66 * Math.max(0, t - 0.06)) * 0.55,
      ),
    ),
    'social-pop.wav': encodeWav(
      renderTone(
        0.11,
        (t) => envExp(t, 0.003, 0.022) * Math.sin(twoPi * (460 + 480 * (1 - Math.exp(-t / 0.025))) * t),
      ),
    ),
    'victory-fanfare.wav': encodeWav(
      renderTone(0.56, (t) => {
        let s = 0;
        for (const [st, f] of [
          [0.0, 523.25],
          [0.09, 659.25],
          [0.18, 783.99],
          [0.27, 1046.5],
        ]) {
          if (t >= st) {
            const dt = t - st;
            s += envExp(dt, 0.005, 0.16) * (Math.sin(twoPi * f * dt) * 0.65 + Math.sin(twoPi * f * 2 * dt) * 0.18);
          }
        }
        return s;
      }),
    ),
  };
}

export function materializeSoundAssets() {
  mkdirSync(soundsDirectory, { recursive: true });
  const buffers = buildSoundBuffers();
  for (const [filename, decoded] of Object.entries(buffers)) {
    const targetPath = resolve(soundsDirectory, filename);
    if (existsSync(targetPath)) {
      const existing = readFileSync(targetPath);
      if (existing.equals(decoded)) continue;
    }
    writeFileSync(targetPath, decoded);
  }
}

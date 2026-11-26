#!/usr/bin/env node
// Generates the placeholder audio used until real CC0 tracks are added.
// Output: soft sine-tone WAV files (8 kHz, 8-bit, mono) under public/audio/.
// Deterministic: same script, same bytes. Every file has a `placeholder: true` row in
// content/licenses.json. The tones are original works of this project, dedicated CC0.
//
// Usage: node scripts/generate-placeholder-audio.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const RATE = 8000;

/** @typedef {{ file: string, seconds: number, notes: number[], pulseHz: number, level: number }} Spec */

/** @type {Spec[]} */
export const PLACEHOLDERS = [
  // Evening: warm major chords with a slow pulse.
  { file: "public/audio/music/placeholder-evening-01.wav", seconds: 30, notes: [220.0, 277.18, 329.63], pulseHz: 0.5, level: 0.22 },
  { file: "public/audio/music/placeholder-evening-02.wav", seconds: 36, notes: [196.0, 246.94, 293.66], pulseHz: 0.4, level: 0.22 },
  { file: "public/audio/music/placeholder-evening-03.wav", seconds: 42, notes: [246.94, 311.13, 369.99], pulseHz: 0.6, level: 0.2 },
  // Late night: low, slightly detuned minor drones.
  { file: "public/audio/music/placeholder-late-night-01.wav", seconds: 33, notes: [110.0, 130.81, 164.81, 111.2], pulseHz: 0.15, level: 0.24 },
  { file: "public/audio/music/placeholder-late-night-02.wav", seconds: 45, notes: [98.0, 116.54, 146.83, 97.3], pulseHz: 0.12, level: 0.24 },
  // Idents (short chimes) and beds (quiet pads).
  { file: "public/audio/idents/placeholder-evening-ident.wav", seconds: 4, notes: [523.25, 659.25], pulseHz: 1, level: 0.25 },
  { file: "public/audio/idents/placeholder-evening-bed.wav", seconds: 10, notes: [261.63, 329.63, 392.0], pulseHz: 0.3, level: 0.12 },
  { file: "public/audio/idents/placeholder-late-night-ident.wav", seconds: 4, notes: [392.0, 369.99], pulseHz: 0.5, level: 0.22 },
  { file: "public/audio/idents/placeholder-late-night-bed.wav", seconds: 10, notes: [82.41, 123.47], pulseHz: 0.1, level: 0.14 },
];

/** @param {Spec} spec */
function render(spec) {
  const n = spec.seconds * RATE;
  const data = Buffer.alloc(n);
  const fade = Math.min(RATE, n / 4); // 1 s fade in/out
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let s = 0;
    for (const f of spec.notes) s += Math.sin(2 * Math.PI * f * t);
    s /= spec.notes.length;
    const pulse = 0.75 + 0.25 * Math.sin(2 * Math.PI * spec.pulseHz * t);
    const env = Math.min(1, i / fade, (n - 1 - i) / fade);
    data[i] = Math.round(128 + 127 * spec.level * s * pulse * env);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + n, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE, 28); // byte rate
  header.writeUInt16LE(1, 32); // block align
  header.writeUInt16LE(8, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(n, 40);
  return Buffer.concat([header, data]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const spec of PLACEHOLDERS) {
    const out = join(root, spec.file);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, render(spec));
    console.log(`${spec.file}  ${spec.seconds * 1000} ms`);
  }
}

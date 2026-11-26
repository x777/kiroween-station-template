// Deterministic CryptoPort for tests: stable keyed hash, counter-based ids.
import type { CryptoPort } from "../types";

/** FNV-1a 32-bit as hex; only needs to be stable and collision-poor for small test sets. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export class StubCrypto implements CryptoPort {
  private n = 0;
  readonly hashedInputs: string[] = [];
  constructor(private readonly salt = "test-salt") {}

  keyedHash(value: string): string {
    this.hashedInputs.push(value);
    return `h${fnv(`${this.salt}|${value}`)}${fnv(`${value}|${this.salt}`)}`;
  }

  randomId(bits: number): string {
    this.n++;
    return `id${String(this.n).padStart(Math.ceil(bits / 8), "0")}`;
  }
}

// Real CryptoPort for the Request_API: HMAC-SHA-256 keyed hashes and CSPRNG ids (Req 1.3, 10.3, 10.4).
import { createHmac, randomBytes } from "node:crypto";
import type { CryptoPort } from "@/lib/requests/types";

export function createCryptoPort(salt: string): CryptoPort {
  return {
    keyedHash: (value) => createHmac("sha256", salt).update(value, "utf8").digest("base64url"),
    randomId: (bits) => randomBytes(Math.max(1, Math.ceil(bits / 8))).toString("base64url"),
  };
}

/** The configured salt, or a random one for this process plus a warning (Req 10.3). */
export function resolveSalt(env: Readonly<Record<string, string | undefined>>, log: (m: string) => void): string {
  const salt = env.REQUESTS_HASH_SALT;
  if (typeof salt === "string" && salt.trim() !== "") return salt;
  log("[requests] REQUESTS_HASH_SALT is not set; using a random salt for this process. Rate limits reset on restart.");
  return randomBytes(32).toString("base64url");
}

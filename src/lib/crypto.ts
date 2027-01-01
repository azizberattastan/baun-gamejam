import "server-only";
import { createHash, randomBytes } from "node:crypto";

/** URL'de taşınabilir, tahmin edilemez rastgele anahtar (256 bit). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Anahtarlar veritabanında yalnızca özet olarak saklanır; DB sızsa bile kullanılamaz. */
export function sha256(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

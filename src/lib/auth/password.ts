import "server-only";
import bcrypt from "bcryptjs";

const COST = 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// Kullanıcı bulunamadığında da aynı sürede cevap vermek için (kullanıcı adı tespiti engeli).
let dummyHash: Promise<string> | null = null;
export async function fakeVerify(plain: string): Promise<false> {
  dummyHash ??= bcrypt.hash("timing-equalizer", COST);
  await bcrypt.compare(plain, await dummyHash);
  return false;
}

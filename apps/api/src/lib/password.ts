// Temporary passwords for users an admin creates (pure apart from the random source).
// 20 characters from crypto.randomInt (a cryptographically secure source, not Math.random), at
// least one lower-case letter, upper-case letter, digit and symbol, so any Supabase password
// policy accepts it. Look-alike characters (0/O, 1/l/I) are left out: an admin may read it out.
import { randomInt as cryptoRandomInt } from "node:crypto";

const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%^&*-_=+?";
export const PASSWORD_ALPHABET = LOWER + UPPER + DIGITS + SYMBOLS;
export const TEMPORARY_PASSWORD_LENGTH = 20;

/** `randomInt(max)` gives 0..max-1 (tests pass a fixed one). */
export function temporaryPassword(randomInt: (max: number) => number = cryptoRandomInt, length: number = TEMPORARY_PASSWORD_LENGTH): string {
  if (length < 4) throw new Error("a password needs at least 4 characters");
  const pick = (set: string) => set[randomInt(set.length)]!;
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < length) chars.push(pick(PASSWORD_ALPHABET));
  // Fisher-Yates shuffle, so the four required characters are not always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

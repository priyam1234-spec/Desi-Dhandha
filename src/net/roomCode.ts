/**
 * Room codes are short enough to type from a link but long enough not to be
 * guessable. Six characters drawn from 20 symbols gives ~64 million codes.
 */
export const ROOM_CODE_LENGTH = 6;

/**
 * Unambiguous alphabet: uppercase, no vowels (which read oddly in codes) and
 * no look-alikes for digits (no 0/O or 1/I). Shared by the server (generation)
 * and the client (input/normalisation) so the two never drift.
 */
export const ROOM_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';

const ROOM_CODE_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/** True when `value` is exactly one server-issued room code. */
export function isValidRoomCode(value: string): boolean {
  return ROOM_CODE_RE.test(value);
}

/**
 * Generate a code that `exists` reports as free, retrying on collisions.
 * `random` is injectable so collisions/duplicates are testable; throws if the
 * space is exhausted instead of handing out a duplicate.
 */
export function generateRoomCode(
  exists: (code: string) => boolean,
  random: () => number = Math.random,
  maxAttempts = 100,
): string {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
      const index = Math.min(ROOM_CODE_ALPHABET.length - 1, Math.floor(random() * ROOM_CODE_ALPHABET.length));
      code += ROOM_CODE_ALPHABET[index];
    }
    if (!exists(code)) return code;
  }
  throw new Error('Could not allocate a unique room code');
}

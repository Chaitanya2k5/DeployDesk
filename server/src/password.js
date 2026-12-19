import { scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import * as argon2 from 'argon2';

const deriveLegacy = promisify(scrypt);
const legacyFormat = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/;
// Only accept the PHC profile we issue. Bound the work before parsing stored costs.
const currentFormat = /^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/;

export function hashPassword(password) {
  return argon2.hash(password, {
    type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1, hashLength: 32,
  });
}

export async function matchesPassword(password, stored) {
  if (currentFormat.test(stored)) return argon2.verify(stored, password);

  const legacy = legacyFormat.exec(stored);
  if (legacy) {
    const [, salt, expected] = legacy;
    const hash = await deriveLegacy(password, salt, 64, {
      N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024,
    });
    return timingSafeEqual(hash, Buffer.from(expected, 'hex'));
  }

  // Keep the expensive step for missing accounts and invalid records.
  await hashPassword(password);
  return false;
}

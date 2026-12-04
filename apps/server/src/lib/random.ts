import { randomInt } from 'node:crypto';
import type { RandomSource } from '@friendly-clash/game-core';

/** Cryptographically secure source for authoritative server-side game rules. */
export const secureRandom: RandomSource = () => randomInt(0, 1_000_000) / 1_000_000;

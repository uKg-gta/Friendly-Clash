import type { CarromPiece } from './types.js';

/** Canonical Carrom board half-extent: playable surface spans [-1, +1] on X and Y. */
export const CARROM_BOARD_HALF_SIZE = 1.0;

export const CARROM_COIN_RADIUS = 0.044;
export const CARROM_STRIKER_RADIUS = 0.056;
export const CARROM_COIN_MASS = 1.0;
export const CARROM_STRIKER_MASS = 2.6;

/** Four corner pocket centers and capture radius. */
export const CARROM_POCKET_OFFSET = 0.915;
export const CARROM_POCKET_RADIUS = 0.088;
export const CARROM_POCKETS: readonly { readonly x: number; readonly y: number }[] = [
  { x: -CARROM_POCKET_OFFSET, y: -CARROM_POCKET_OFFSET },
  { x: CARROM_POCKET_OFFSET, y: -CARROM_POCKET_OFFSET },
  { x: -CARROM_POCKET_OFFSET, y: CARROM_POCKET_OFFSET },
  { x: CARROM_POCKET_OFFSET, y: CARROM_POCKET_OFFSET },
] as const;

/** Baseline geometry: striker slides within [-0.56, +0.56] at distance 0.69 from center. */
export const CARROM_BASELINE_OFFSET = 0.69;
export const CARROM_BASELINE_HALF_SPAN = 0.56;

export const CARROM_MIN_POWER = 0.08;
export const CARROM_MAX_POWER = 1.0;
export const CARROM_MAX_STRIKER_SPEED = 4.6;

const SIM_DT = 1 / 120;
const SIM_MAX_STEPS = 120 * 10;
const FRICTION_DECEL = 1.15;
const VISCOUS_DAMPING = 0.9985;
const STOP_SPEED = 0.015;
const PIECE_RESTITUTION = 0.88;
const WALL_RESTITUTION = 0.78;

export interface CarromPoint {
  readonly x: number;
  readonly y: number;
}

export interface CarromSimulationFrame {
  readonly striker: (CarromPoint & { readonly pocketed: boolean }) | null;
  readonly pieces: readonly CarromPiece[];
}

export interface CarromShotSimulationResult {
  readonly finalPieces: readonly CarromPiece[];
  readonly pocketedPieceIds: readonly string[];
  readonly strikerPocketed: boolean;
  readonly stepsSimulated: number;
  readonly frames: readonly CarromSimulationFrame[];
}

function roundCoord(value: number): number {
  const rounded = Math.round(value * 100_000) / 100_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Maps a seat index and normalized strikerPos (-1..1) to canonical board (x, y).
 * - 2 players: Seat 0 = South (+Y), Seat 1 = North (-Y).
 * - 4 players: Seat 0 = South (+Y), Seat 1 = West (-X), Seat 2 = North (-Y), Seat 3 = East (+X).
 */
export function getBaselineSide(seat: number, playerCount: number): 'south' | 'west' | 'north' | 'east' {
  if (playerCount === 2) {
    return seat === 0 ? 'south' : 'north';
  }
  switch (seat % 4) {
    case 0:
      return 'south';
    case 1:
      return 'west';
    case 2:
      return 'north';
    default:
      return 'east';
  }
}

export function getStrikerCoordinates(seat: number, playerCount: number, strikerPos: number): CarromPoint {
  const clamped = Math.max(-1, Math.min(1, strikerPos));
  const offset = clamped * CARROM_BASELINE_HALF_SPAN;
  const side = getBaselineSide(seat, playerCount);
  switch (side) {
    case 'south':
      return { x: roundCoord(offset), y: CARROM_BASELINE_OFFSET };
    case 'north':
      return { x: roundCoord(-offset), y: -CARROM_BASELINE_OFFSET };
    case 'west':
      return { x: -CARROM_BASELINE_OFFSET, y: roundCoord(-offset) };
    case 'east':
      return { x: CARROM_BASELINE_OFFSET, y: roundCoord(offset) };
  }
}

export function isValidStrikerPosition(
  pieces: readonly CarromPiece[],
  seat: number,
  playerCount: number,
  strikerPos: number,
): boolean {
  if (!Number.isFinite(strikerPos) || strikerPos < -1 || strikerPos > 1) return false;
  const striker = getStrikerCoordinates(seat, playerCount, strikerPos);
  const minDistSq = (CARROM_STRIKER_RADIUS + CARROM_COIN_RADIUS - 0.002) ** 2;
  for (const piece of pieces) {
    const dx = piece.x - striker.x;
    const dy = piece.y - striker.y;
    if (dx * dx + dy * dy < minDistSq) return false;
  }
  return true;
}

export function findNearestValidStrikerPosition(
  pieces: readonly CarromPiece[],
  seat: number,
  playerCount: number,
  preferredPos = 0,
): number {
  const clamped = Math.max(-1, Math.min(1, preferredPos));
  if (isValidStrikerPosition(pieces, seat, playerCount, clamped)) return clamped;
  for (let step = 1; step <= 40; step += 1) {
    const delta = step * 0.05;
    if (clamped + delta <= 1 && isValidStrikerPosition(pieces, seat, playerCount, clamped + delta)) {
      return roundCoord(clamped + delta);
    }
    if (clamped - delta >= -1 && isValidStrikerPosition(pieces, seat, playerCount, clamped - delta)) {
      return roundCoord(clamped - delta);
    }
  }
  return clamped;
}

/** Creates the canonical 19-coin hexagonal Carrom center rack (1 Queen, 9 White, 9 Black). */
export function createInitialCarromPieces(): readonly CarromPiece[] {
  const spacing = CARROM_COIN_RADIUS * 2 + 0.002;
  const pieces: CarromPiece[] = [{ id: 'queen', type: 'queen', x: 0, y: 0 }];

  let whiteIndex = 1;
  let blackIndex = 1;

  // Inner ring: 6 coins alternating white and black (white at 0, 120, 240 deg to form the Y)
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3 - Math.PI / 2;
    const isWhite = i % 2 === 0;
    const id = isWhite ? `w${whiteIndex++}` : `b${blackIndex++}`;
    pieces.push({
      id,
      type: isWhite ? 'white' : 'black',
      x: roundCoord(Math.cos(angle) * spacing),
      y: roundCoord(Math.sin(angle) * spacing),
    });
  }

  // Outer ring: 12 coins — 6 vertices (all white on even, black on odd) + 6 edge midpoints
  for (let i = 0; i < 12; i += 1) {
    const isVertex = i % 2 === 0;
    const angle = (i * Math.PI) / 6 - Math.PI / 2;
    const radius = isVertex ? spacing * 2 : spacing * Math.sqrt(3);
    // Vertex indices 0, 4, 8 continue the white Y-spokes; indices 2, 6, 10 are white too (6 white, 6 black)
    const isWhite = isVertex;
    const id = isWhite ? `w${whiteIndex++}` : `b${blackIndex++}`;
    pieces.push({
      id,
      type: isWhite ? 'white' : 'black',
      x: roundCoord(Math.cos(angle) * radius),
      y: roundCoord(Math.sin(angle) * radius),
    });
  }

  return pieces;
}

/** Finds a free spot near the board center (0, 0) to return a Queen or penalty coin. */
export function findCenterReturnSpot(pieces: readonly CarromPiece[]): CarromPoint {
  const minDistSq = (CARROM_COIN_RADIUS * 2 + 0.004) ** 2;
  const isFree = (x: number, y: number): boolean => {
    if (Math.abs(x) > 0.6 || Math.abs(y) > 0.6) return false;
    for (const piece of pieces) {
      const dx = piece.x - x;
      const dy = piece.y - y;
      if (dx * dx + dy * dy < minDistSq) return false;
    }
    return true;
  };

  if (isFree(0, 0)) return { x: 0, y: 0 };
  for (let ring = 1; ring <= 8; ring += 1) {
    const radius = ring * (CARROM_COIN_RADIUS * 2 + 0.006);
    const samples = ring * 8;
    for (let i = 0; i < samples; i += 1) {
      const angle = (i * 2 * Math.PI) / samples;
      const x = roundCoord(Math.cos(angle) * radius);
      const y = roundCoord(Math.sin(angle) * radius);
      if (isFree(x, y)) return { x, y };
    }
  }
  return { x: 0, y: 0 };
}

interface SimBody {
  readonly id: string;
  readonly isStriker: boolean;
  readonly type: CarromPiece['type'] | 'striker';
  readonly radius: number;
  readonly mass: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

function isPocketed(x: number, y: number): boolean {
  const rSq = CARROM_POCKET_RADIUS * CARROM_POCKET_RADIUS;
  for (const pocket of CARROM_POCKETS) {
    const dx = x - pocket.x;
    const dy = y - pocket.y;
    if (dx * dx + dy * dy <= rSq) return true;
  }
  return false;
}

/**
 * Pure deterministic fixed-timestep 2D Carrom shot simulator.
 * Used authoritatively by the server and identically by mobile for shot playback.
 */
export function simulateCarromShot(options: {
  readonly pieces: readonly CarromPiece[];
  readonly seat: number;
  readonly playerCount: number;
  readonly strikerPos: number;
  readonly angle: number;
  readonly power: number;
  /** When true, records downsampled 60fps keyframes for smooth client animation. */
  readonly recordFrames?: boolean;
}): CarromShotSimulationResult {
  const strikerOrigin = getStrikerCoordinates(options.seat, options.playerCount, options.strikerPos);
  const clampedPower = Math.max(CARROM_MIN_POWER, Math.min(CARROM_MAX_POWER, options.power));
  const initialSpeed = clampedPower * CARROM_MAX_STRIKER_SPEED;

  const bodies: SimBody[] = [
    {
      id: '__striker__',
      isStriker: true,
      type: 'striker',
      radius: CARROM_STRIKER_RADIUS,
      mass: CARROM_STRIKER_MASS,
      x: strikerOrigin.x,
      y: strikerOrigin.y,
      vx: Math.cos(options.angle) * initialSpeed,
      vy: Math.sin(options.angle) * initialSpeed,
      pocketed: false,
    },
    ...options.pieces.map((piece) => ({
      id: piece.id,
      isStriker: false,
      type: piece.type,
      radius: CARROM_COIN_RADIUS,
      mass: CARROM_COIN_MASS,
      x: piece.x,
      y: piece.y,
      vx: 0,
      vy: 0,
      pocketed: false,
    })),
  ];

  const pocketedPieceIds: string[] = [];
  let strikerPocketed = false;
  const frames: CarromSimulationFrame[] = [];

  const snapshotFrame = () => {
    const strikerBody = bodies[0]!;
    frames.push({
      striker: { x: roundCoord(strikerBody.x), y: roundCoord(strikerBody.y), pocketed: strikerBody.pocketed },
      pieces: bodies
        .slice(1)
        .filter((body) => !body.pocketed)
        .map((body) => ({
          id: body.id,
          type: body.type as CarromPiece['type'],
          x: roundCoord(body.x),
          y: roundCoord(body.y),
        })),
    });
  };

  if (options.recordFrames) snapshotFrame();

  let steps = 0;
  for (; steps < SIM_MAX_STEPS; steps += 1) {
    // 1. Integrate positions
    for (const body of bodies) {
      if (body.pocketed) continue;
      body.x += body.vx * SIM_DT;
      body.y += body.vy * SIM_DT;
    }

    // 2. Check pocket captures
    for (const body of bodies) {
      if (body.pocketed) continue;
      if (isPocketed(body.x, body.y)) {
        body.pocketed = true;
        body.vx = 0;
        body.vy = 0;
        if (body.isStriker) {
          strikerPocketed = true;
        } else {
          pocketedPieceIds.push(body.id);
        }
      }
    }

    // 3. Wall collisions
    for (const body of bodies) {
      if (body.pocketed) continue;
      const limit = CARROM_BOARD_HALF_SIZE - body.radius;
      if (body.x < -limit) {
        body.x = -limit;
        if (body.vx < 0) body.vx = -body.vx * WALL_RESTITUTION;
      } else if (body.x > limit) {
        body.x = limit;
        if (body.vx > 0) body.vx = -body.vx * WALL_RESTITUTION;
      }
      if (body.y < -limit) {
        body.y = -limit;
        if (body.vy < 0) body.vy = -body.vy * WALL_RESTITUTION;
      } else if (body.y > limit) {
        body.y = limit;
        if (body.vy > 0) body.vy = -body.vy * WALL_RESTITUTION;
      }
    }

    // 4. Pairwise elastic circle collisions (2 solver passes for tight racks)
    for (let pass = 0; pass < 2; pass += 1) {
      for (let i = 0; i < bodies.length; i += 1) {
        const a = bodies[i]!;
        if (a.pocketed) continue;
        for (let j = i + 1; j < bodies.length; j += 1) {
          const b = bodies[j]!;
          if (b.pocketed) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.radius + b.radius;
          const distSq = dx * dx + dy * dy;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-8 ? dx / dist : 1;
          const ny = dist > 1e-8 ? dy / dist : 0;
          const overlap = minDist - dist;

          const invMassA = 1 / a.mass;
          const invMassB = 1 / b.mass;
          const invMassSum = invMassA + invMassB;

          // Positional separation
          const sep = overlap / invMassSum;
          a.x -= nx * sep * invMassA;
          a.y -= ny * sep * invMassA;
          b.x += nx * sep * invMassB;
          b.y += ny * sep * invMassB;

          // Impulse resolution along contact normal
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const velAlongNormal = rvx * nx + rvy * ny;
          if (velAlongNormal < 0) {
            const impulse = (-(1 + PIECE_RESTITUTION) * velAlongNormal) / invMassSum;
            a.vx -= impulse * invMassA * nx;
            a.vy -= impulse * invMassA * ny;
            b.vx += impulse * invMassB * nx;
            b.vy += impulse * invMassB * ny;
          }
        }
      }
    }

    // 5. Friction & sleep check
    let anyMoving = false;
    for (const body of bodies) {
      if (body.pocketed) continue;
      body.vx *= VISCOUS_DAMPING;
      body.vy *= VISCOUS_DAMPING;
      const speed = Math.hypot(body.vx, body.vy);
      if (speed <= STOP_SPEED) {
        body.vx = 0;
        body.vy = 0;
      } else {
        const nextSpeed = Math.max(0, speed - FRICTION_DECEL * SIM_DT);
        if (nextSpeed <= STOP_SPEED) {
          body.vx = 0;
          body.vy = 0;
        } else {
          const scale = nextSpeed / speed;
          body.vx *= scale;
          body.vy *= scale;
          anyMoving = true;
        }
      }
    }

    // Downsample 120Hz -> 60fps keyframes when recording playback
    if (options.recordFrames && (steps % 2 === 1 || !anyMoving)) {
      snapshotFrame();
    }

    if (!anyMoving) {
      steps += 1;
      break;
    }
  }

  const finalPieces: CarromPiece[] = bodies
    .slice(1)
    .filter((body) => !body.pocketed)
    .map((body) => ({
      id: body.id,
      type: body.type as CarromPiece['type'],
      x: roundCoord(body.x),
      y: roundCoord(body.y),
    }));

  return {
    finalPieces,
    pocketedPieceIds,
    strikerPocketed,
    stepsSimulated: steps,
    frames,
  };
}

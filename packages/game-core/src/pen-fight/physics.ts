import {
  PEN_FIGHT_DESK,
  PEN_FIGHT_PEN,
  type PenFightPenState,
  type PenFightReplayFrame,
  type PenFightReplayPen,
} from './types.js';

const DT = 1 / 120;
const MAX_SIM_STEPS = 360;
const FRAME_STRIDE = 8;
const MIN_IMPULSE = 0.65;
const MAX_IMPULSE = 2.95;
const LINEAR_DAMPING = 0.976;
const ANGULAR_DAMPING = 0.968;
const LINEAR_STOP_SQ = 0.0004;
const ANGULAR_STOP = 0.025;
const RESTITUTION = 0.78;
const CONTACT_LEVER_SCALE = 0.85;

interface MutablePen {
  playerId: string;
  skin: PenFightPenState['skin'];
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  omega: number;
  onDesk: boolean;
  fellAtStep: number | null;
}

export interface PenFightSimulationOutput {
  readonly pens: readonly PenFightPenState[];
  readonly collisions: number;
  readonly knockedOffIds: readonly string[];
  readonly frames: readonly PenFightReplayFrame[];
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function snapshotPens(pens: readonly MutablePen[]): readonly PenFightReplayPen[] {
  return pens.map((pen) => ({
    playerId: pen.playerId,
    x: round4(pen.x),
    y: round4(pen.y),
    angle: round4(pen.angle),
    onDesk: pen.onDesk,
  }));
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Closest points between two 2D line segments P1-P2 and Q1-Q2.
 * Returns { px, py, qx, qy, distSq }.
 */
function closestSegmentPoints(
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  q1x: number,
  q1y: number,
  q2x: number,
  q2y: number,
): { px: number; py: number; qx: number; qy: number; distSq: number } {
  const d1x = p2x - p1x;
  const d1y = p2y - p1y;
  const d2x = q2x - q1x;
  const d2y = q2y - q1y;
  const rx = p1x - q1x;
  const ry = p1y - q1y;

  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const f = d2x * rx + d2y * ry;

  let s = 0;
  let t = 0;

  if (a <= 1e-12 && e <= 1e-12) {
    s = 0;
    t = 0;
  } else if (a <= 1e-12) {
    t = clamp01(f / e);
  } else {
    const c = d1x * rx + d1y * ry;
    if (e <= 1e-12) {
      s = clamp01(-c / a);
    } else {
      const b = d1x * d2x + d1y * d2y;
      const denom = a * e - b * b;
      if (denom !== 0) {
        s = clamp01((b * f - c * e) / denom);
      } else {
        s = 0;
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }

  const px = p1x + d1x * s;
  const py = p1y + d1y * s;
  const qx = q1x + d2x * t;
  const qy = q1y + d2y * t;
  const dx = px - qx;
  const dy = py - qy;
  return { px, py, qx, qy, distSq: dx * dx + dy * dy };
}

function resolveCapsulePair(a: MutablePen, b: MutablePen): boolean {
  const hl = PEN_FIGHT_PEN.halfLength;
  const minDist = PEN_FIGHT_PEN.radius * 2;
  const minDistSq = minDist * minDist;

  const acx = Math.cos(a.angle) * hl;
  const acy = Math.sin(a.angle) * hl;
  const bcx = Math.cos(b.angle) * hl;
  const bcy = Math.sin(b.angle) * hl;

  const closest = closestSegmentPoints(
    a.x - acx,
    a.y - acy,
    a.x + acx,
    a.y + acy,
    b.x - bcx,
    b.y - bcy,
    b.x + bcx,
    b.y + bcy,
  );

  if (closest.distSq >= minDistSq) return false;

  const dist = Math.sqrt(closest.distSq);
  let nx = dist > 1e-8 ? (closest.qx - closest.px) / dist : b.x - a.x;
  let ny = dist > 1e-8 ? (closest.qy - closest.py) / dist : b.y - a.y;
  const nLen = Math.hypot(nx, ny);
  if (nLen <= 1e-8) {
    nx = 1;
    ny = 0;
  } else {
    nx /= nLen;
    ny /= nLen;
  }

  // Separate overlap symmetrically
  const overlap = minDist - dist;
  if (overlap > 0) {
    const shift = overlap * 0.505;
    a.x -= nx * shift;
    a.y -= ny * shift;
    b.x += nx * shift;
    b.y += ny * shift;
  }

  const contactX = (closest.px + closest.qx) * 0.5;
  const contactY = (closest.py + closest.qy) * 0.5;
  const rAx = contactX - a.x;
  const rAy = contactY - a.y;
  const rBx = contactX - b.x;
  const rBy = contactY - b.y;

  // Point velocity at contact: v + omega x r = (vx - omega * ry, vy + omega * rx)
  const vAx = a.vx - a.omega * rAy;
  const vAy = a.vy + a.omega * rAx;
  const vBx = b.vx - b.omega * rBy;
  const vBy = b.vy + b.omega * rBx;

  const rvx = vBx - vAx;
  const rvy = vBy - vAy;
  const velAlongNormal = rvx * nx + rvy * ny;
  if (velAlongNormal > 0) return false;

  const invMass = 1 / PEN_FIGHT_PEN.mass;
  const invInertia = 1 / PEN_FIGHT_PEN.inertia;
  const rACrossN = rAx * ny - rAy * nx;
  const rBCrossN = rBx * ny - rBy * nx;
  const denom = invMass + invMass + rACrossN * rACrossN * invInertia + rBCrossN * rBCrossN * invInertia;

  const j = (-(1 + RESTITUTION) * velAlongNormal) / denom;
  const jx = j * nx;
  const jy = j * ny;

  a.vx -= jx * invMass;
  a.vy -= jy * invMass;
  a.omega -= (rAx * jy - rAy * jx) * invInertia;

  b.vx += jx * invMass;
  b.vy += jy * invMass;
  b.omega += (rBx * jy - rBy * jx) * invInertia;

  return true;
}

/**
 * Deterministic fixed-timestep 2D oriented rigid-body capsule simulation for a Pen Fight flick.
 * Flicking at contactOffset=0 drives straight; off-center contactOffset in [-1, 1] applies torque/spin.
 */
export function simulatePenFightFlick(
  initialPens: readonly PenFightPenState[],
  activePlayerId: string,
  contactOffset: number,
  angle: number,
  power: number,
): PenFightSimulationOutput {
  const pens: MutablePen[] = initialPens.map((pen) => ({
    ...pen,
    vx: 0,
    vy: 0,
    omega: 0,
  }));

  const active = pens.find((pen) => pen.playerId === activePlayerId);
  if (!active || !active.onDesk) {
    return {
      pens: initialPens,
      collisions: 0,
      knockedOffIds: [],
      frames: [{ step: 0, pens: snapshotPens(pens) }],
    };
  }

  // Apply flick impulse at the chosen contact point along the pen axis
  const impulseMag = MIN_IMPULSE + power * (MAX_IMPULSE - MIN_IMPULSE);
  const jx = Math.cos(angle) * impulseMag;
  const jy = Math.sin(angle) * impulseMag;

  const leverDist = contactOffset * PEN_FIGHT_PEN.halfLength * CONTACT_LEVER_SCALE;
  const rx = Math.cos(active.angle) * leverDist;
  const ry = Math.sin(active.angle) * leverDist;

  active.vx += jx / PEN_FIGHT_PEN.mass;
  active.vy += jy / PEN_FIGHT_PEN.mass;
  active.omega += (rx * jy - ry * jx) / PEN_FIGHT_PEN.inertia;

  const frames: PenFightReplayFrame[] = [{ step: 0, pens: snapshotPens(pens) }];
  const knockedOffIds: string[] = [];
  let collisions = 0;
  let lastRecordedStep = 0;

  for (let step = 1; step <= MAX_SIM_STEPS; step += 1) {
    let anyMoving = false;
    let fellThisStep = false;

    for (const pen of pens) {
      if (!pen.onDesk) continue;
      pen.x += pen.vx * DT;
      pen.y += pen.vy * DT;
      pen.angle = normalizeAngle(pen.angle + pen.omega * DT);
      pen.vx *= LINEAR_DAMPING;
      pen.vy *= LINEAR_DAMPING;
      pen.omega *= ANGULAR_DAMPING;

      if (pen.vx * pen.vx + pen.vy * pen.vy < LINEAR_STOP_SQ) {
        pen.vx = 0;
        pen.vy = 0;
      }
      if (Math.abs(pen.omega) < ANGULAR_STOP) {
        pen.omega = 0;
      }
    }

    // Resolve pairwise capsule collisions (2 iterations for stability in 3P/4P)
    for (let iter = 0; iter < 2; iter += 1) {
      for (let i = 0; i < pens.length; i += 1) {
        const a = pens[i]!;
        if (!a.onDesk) continue;
        for (let j = i + 1; j < pens.length; j += 1) {
          const b = pens[j]!;
          if (!b.onDesk) continue;
          if (resolveCapsulePair(a, b)) {
            collisions += 1;
          }
        }
      }
    }

    // Check desk edge fall-off (wall-less school desk)
    for (const pen of pens) {
      if (!pen.onDesk) continue;
      if (Math.abs(pen.x) > PEN_FIGHT_DESK.halfWidth || Math.abs(pen.y) > PEN_FIGHT_DESK.halfHeight) {
        pen.onDesk = false;
        pen.fellAtStep = step;
        pen.vx = 0;
        pen.vy = 0;
        pen.omega = 0;
        knockedOffIds.push(pen.playerId);
        fellThisStep = true;
      } else if (pen.vx !== 0 || pen.vy !== 0 || pen.omega !== 0) {
        anyMoving = true;
      }
    }

    if (fellThisStep || step % FRAME_STRIDE === 0 || !anyMoving) {
      frames.push({ step, pens: snapshotPens(pens) });
      lastRecordedStep = step;
    }

    if (!anyMoving) break;
  }

  // Ensure final settled frame is recorded
  const finalStep = Math.max(lastRecordedStep, 1);
  if (frames[frames.length - 1]?.step !== lastRecordedStep) {
    frames.push({ step: finalStep, pens: snapshotPens(pens) });
  }

  const settledPens: PenFightPenState[] = pens.map((pen) => ({
    playerId: pen.playerId,
    skin: pen.skin,
    x: round4(pen.x),
    y: round4(pen.y),
    angle: round4(pen.angle),
    vx: 0,
    vy: 0,
    omega: 0,
    onDesk: pen.onDesk,
    fellAtStep: pen.fellAtStep,
  }));

  return {
    pens: settledPens,
    collisions,
    knockedOffIds,
    frames,
  };
}

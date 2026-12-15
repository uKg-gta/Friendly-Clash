import {
  CARROM_BOARD_HALF_SIZE,
  CARROM_MAX_POWER,
  CARROM_MIN_POWER,
  CARROM_STRIKER_RADIUS,
  getBaselineSide,
  getStrikerCoordinates,
} from '@friendly-clash/game-core';

export const CARROM_BOARD_MODES = ['3d', '2.5d'];

export function resolveCarromBoardMode(preferredMode = '3d', sceneError = null) {
  if (sceneError) return '2.5d';
  return preferredMode === '2.5d' ? '2.5d' : '3d';
}

export function normalizeAngleRadians(angle) {
  let a = angle;
  while (a <= -Math.PI) a += Math.PI * 2;
  while (a > Math.PI) a -= Math.PI * 2;
  return a;
}

export function getSeatRotationRadians(viewerSeat, playerCount) {
  if (viewerSeat === null || viewerSeat === undefined) return 0;
  const side = getBaselineSide(viewerSeat, playerCount);
  switch (side) {
    case 'south':
      return 0;
    case 'north':
      return Math.PI;
    case 'west':
      return -Math.PI / 2;
    case 'east':
      return Math.PI / 2;
    default:
      return 0;
  }
}

export function boardToViewCoords(x, y, rotationRad) {
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  return {
    x: x * cos - y * sin,
    y: x * sin + y * cos,
  };
}

export function viewToBoardCoords(vx, vy, rotationRad) {
  const cos = Math.cos(-rotationRad);
  const sin = Math.sin(-rotationRad);
  return {
    x: vx * cos - vy * sin,
    y: vx * sin + vy * cos,
  };
}

export function viewToBoardAngle(viewAngle, rotationRad) {
  return normalizeAngleRadians(viewAngle - rotationRad);
}

export function getSliderDirectionSign(seat, playerCount, rotationRad) {
  const rightPos = getStrikerCoordinates(seat, playerCount, 1);
  const viewPos = boardToViewCoords(rightPos.x, rightPos.y, rotationRad);
  return viewPos.x >= 0 ? 1 : -1;
}

function raycastBoardWall(ox, oy, dirX, dirY, maxDist) {
  const limit = CARROM_BOARD_HALF_SIZE - CARROM_STRIKER_RADIUS;
  let bestT = maxDist;
  let hitNormalX = 0;
  let hitNormalY = 0;

  if (Math.abs(dirX) > 1e-6) {
    const tRight = (limit - ox) / dirX;
    if (tRight > 1e-4 && tRight < bestT) {
      bestT = tRight;
      hitNormalX = -1;
      hitNormalY = 0;
    }
    const tLeft = (-limit - ox) / dirX;
    if (tLeft > 1e-4 && tLeft < bestT) {
      bestT = tLeft;
      hitNormalX = 1;
      hitNormalY = 0;
    }
  }

  if (Math.abs(dirY) > 1e-6) {
    const tBottom = (limit - oy) / dirY;
    if (tBottom > 1e-4 && tBottom < bestT) {
      bestT = tBottom;
      hitNormalX = 0;
      hitNormalY = -1;
    }
    const tTop = (-limit - oy) / dirY;
    if (tTop > 1e-4 && tTop < bestT) {
      bestT = tTop;
      hitNormalX = 0;
      hitNormalY = 1;
    }
  }

  return {
    t: bestT,
    x: ox + dirX * bestT,
    y: oy + dirY * bestT,
    hitWall: hitNormalX !== 0 || hitNormalY !== 0,
    normalX: hitNormalX,
    normalY: hitNormalY,
  };
}

export function computeSlingshotAim({
  strikerViewX,
  strikerViewY,
  pullViewX,
  pullViewY,
  maxPullDistance = 0.62,
  minPower = CARROM_MIN_POWER,
  maxPower = CARROM_MAX_POWER,
}) {
  const dx = pullViewX - strikerViewX;
  const dy = pullViewY - strikerViewY;
  const pullDist = Math.hypot(dx, dy);
  const rawPower = maxPullDistance > 0 ? pullDist / maxPullDistance : 0;

  if (rawPower < minPower || pullDist < 1e-4) {
    return {
      armed: false,
      power: 0,
      viewAngle: -Math.PI / 2,
      pullDist,
      guidePoints: [],
    };
  }

  const power = Math.min(maxPower, Math.max(minPower, rawPower));
  const dirX = -dx / pullDist;
  const dirY = -dy / pullDist;
  const viewAngle = Math.atan2(dirY, dirX);

  const guideLength = 0.48 + power * 1.15;
  const firstHit = raycastBoardWall(strikerViewX, strikerViewY, dirX, dirY, guideLength);
  const guidePoints = [
    { x: strikerViewX, y: strikerViewY },
    { x: firstHit.x, y: firstHit.y },
  ];

  const remaining = guideLength - firstHit.t;
  if (firstHit.hitWall && remaining > 0.08) {
    const reflX = firstHit.normalX !== 0 ? -dirX : dirX;
    const reflY = firstHit.normalY !== 0 ? -dirY : dirY;
    const secondHit = raycastBoardWall(firstHit.x, firstHit.y, reflX, reflY, Math.min(remaining * 0.65, 0.45));
    guidePoints.push({ x: secondHit.x, y: secondHit.y });
  }

  return {
    armed: true,
    power,
    viewAngle,
    pullDist: Math.min(pullDist, maxPullDistance),
    guidePoints,
  };
}

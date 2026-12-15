export type CarromBoardMode = '3d' | '2.5d';

export interface CarromViewPoint {
  readonly x: number;
  readonly y: number;
}

export interface CarromSlingshotAim {
  readonly armed: boolean;
  readonly power: number;
  readonly viewAngle: number;
  readonly pullDist: number;
  readonly guidePoints: readonly CarromViewPoint[];
}

export const CARROM_BOARD_MODES: readonly CarromBoardMode[];

export function resolveCarromBoardMode(
  preferredMode?: CarromBoardMode,
  sceneError?: Error | string | null,
): CarromBoardMode;

export function normalizeAngleRadians(angle: number): number;

export function getSeatRotationRadians(viewerSeat: number | null | undefined, playerCount: number): number;

export function boardToViewCoords(x: number, y: number, rotationRad: number): CarromViewPoint;

export function viewToBoardCoords(vx: number, vy: number, rotationRad: number): CarromViewPoint;

export function viewToBoardAngle(viewAngle: number, rotationRad: number): number;

export function getSliderDirectionSign(seat: number, playerCount: number, rotationRad: number): 1 | -1;

export function computeSlingshotAim(options: {
  readonly strikerViewX: number;
  readonly strikerViewY: number;
  readonly pullViewX: number;
  readonly pullViewY: number;
  readonly maxPullDistance?: number;
  readonly minPower?: number;
  readonly maxPower?: number;
}): CarromSlingshotAim;

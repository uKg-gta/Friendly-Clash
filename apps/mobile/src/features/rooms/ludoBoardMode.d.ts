export type LudoBoardMode = '3d' | '2d-fallback';

export declare function getLudoBoardMode(sceneError: { message: string } | null, enabled?: boolean): LudoBoardMode;

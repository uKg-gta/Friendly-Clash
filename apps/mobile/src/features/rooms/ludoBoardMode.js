export function getLudoBoardMode(sceneError, enabled = false) {
  return enabled && !sceneError ? '3d' : '2d-fallback';
}

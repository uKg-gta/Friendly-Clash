export function getLudoBoardMode(sceneError) {
  return sceneError ? '2d-fallback' : '3d';
}

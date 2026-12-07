import type * as THREE from 'three';

export declare function createThreeRenderer(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
  canvasAdapter: HTMLCanvasElement,
  RendererConstructor?: new (parameters: THREE.WebGLRendererParameters) => THREE.WebGLRenderer,
): THREE.WebGLRenderer;

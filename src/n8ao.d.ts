declare module 'n8ao' {
  import type { Camera, Color, Scene } from 'three';
  import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
  export class N8AOPass extends Pass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    configuration: {
      aoRadius: number;
      distanceFalloff: number;
      intensity: number;
      color: Color;
      gammaCorrection: boolean;
      halfRes: boolean;
      screenSpaceRadius: boolean;
      aoSamples: number;
      denoiseSamples: number;
      denoiseRadius: number;
      transparencyAware: boolean;
      [k: string]: unknown;
    };
    /** Turns transparencyAware on by itself when the scene has see-through materials. */
    autoDetectTransparency: boolean;
    setQualityMode(mode: string): void;
    setSize(width: number, height: number): void;
  }
}

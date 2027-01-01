import * as THREE from 'three';
import type { RendererDiagnostics } from '../diagnostics/types.ts';
import { extractRendererStrings, probeWebGL2 } from '../diagnostics/webgl.ts';
import { isNativeAndroid } from '../platform/nativeBridge.ts';
import { isMobileHardwareProfile } from '../state/graphicsSettings.ts';

export interface RendererEvents {
  onContextLost: () => void;
  onContextRestored: () => void;
  onFatalError: (message: string) => void;
}

const MAX_PIXEL_RATIO = 2;

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private readonly diagnostics: RendererDiagnostics;
  private readonly events: RendererEvents;
  private renderer: THREE.WebGLRenderer | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private maxPixelRatio = MAX_PIXEL_RATIO;
  private shadowsEnabled = true;
  private disposed = false;
  private contextLost = false;
  private pendingRestoreFlag = false;

  constructor(
    canvas: HTMLCanvasElement,
    diagnostics: RendererDiagnostics,
    events: RendererEvents,
  ) {
    this.canvas = canvas;
    this.diagnostics = diagnostics;
    this.events = events;
  }

  get threeRenderer(): THREE.WebGLRenderer | null {
    return this.renderer;
  }

  get isContextLost(): boolean {
    return this.contextLost;
  }

  init(): boolean {
    this.diagnostics.status = 'initializing';
    this.diagnostics.lastError = null;

    const probe = probeWebGL2(this.canvas);
    this.diagnostics.webgl2Supported = probe.supported;
    this.diagnostics.glVersion = probe.glVersion;
    this.diagnostics.rendererName = probe.rendererName;
    this.diagnostics.vendorName = probe.vendorName;

    if (!probe.supported || !probe.context) {
      this.diagnostics.status = 'unavailable';
      this.diagnostics.lastError = probe.reason ?? 'WebGL2 is unavailable.';
      this.events.onFatalError(this.diagnostics.lastError);
      return false;
    }

    try {
      const mobileGpu = isNativeAndroid() || isMobileHardwareProfile();
      const renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        context: probe.context,
        antialias: !mobileGpu,
        powerPreference: mobileGpu ? 'default' : 'high-performance',
      });
      this.renderer = renderer;
      this.configureRenderer(renderer);
      this.attachListeners();
      this.updateSize();
      this.diagnostics.status = 'ready';
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.diagnostics.status = 'error';
      this.diagnostics.lastError = `Three.js WebGLRenderer init failed: ${message}`;
      this.events.onFatalError(this.diagnostics.lastError);
      return false;
    }
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (!this.renderer || this.contextLost || this.disposed) {
      return;
    }
    this.renderer.render(scene, camera);

    if (this.pendingRestoreFlag) {
      this.pendingRestoreFlag = false;
      this.diagnostics.status = 'ready';
    }
  }

  setQualitySettings(maxPixelRatio: number, shadowsEnabled: boolean, shadowAutoUpdate = true): void {
    this.maxPixelRatio = Math.max(0.75, Math.min(MAX_PIXEL_RATIO, maxPixelRatio));
    this.shadowsEnabled = shadowsEnabled;
    if (this.renderer && !this.contextLost) {
      this.renderer.shadowMap.enabled = shadowsEnabled;
      this.renderer.shadowMap.autoUpdate = shadowsEnabled && shadowAutoUpdate;
      this.renderer.shadowMap.needsUpdate = shadowsEnabled;
      this.updateSize();
    }
  }

  updateSize(): void {
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);

    this.diagnostics.canvasWidth = width;
    this.diagnostics.canvasHeight = height;
    this.diagnostics.pixelRatio = pixelRatio;

    if (this.renderer && !this.contextLost) {
      this.renderer.setPixelRatio(pixelRatio);
      this.renderer.setSize(width, height, false);
      const size = new THREE.Vector2();
      this.renderer.getDrawingBufferSize(size);
      this.diagnostics.backingWidth = Math.round(size.x);
      this.diagnostics.backingHeight = Math.round(size.y);
    }
  }

  getAspect(): number {
    const width = Math.max(1, this.diagnostics.canvasWidth || window.innerWidth);
    const height = Math.max(1, this.diagnostics.canvasHeight || window.innerHeight);
    return width / height;
  }

  private configureRenderer(renderer: THREE.WebGLRenderer): void {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = this.shadowsEnabled;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    if (this.disposed) {
      return;
    }
    this.contextLost = true;
    this.diagnostics.contextLossCount += 1;
    this.diagnostics.status = 'context_lost';
    this.events.onContextLost();
  };

  private readonly handleContextRestored = (): void => {
    if (this.disposed) {
      return;
    }

    const gl = this.canvas.getContext('webgl2');
    if (!gl || !this.renderer) {
      this.diagnostics.status = 'error';
      this.diagnostics.lastError = 'WebGL2 context could not be restored.';
      this.events.onFatalError(this.diagnostics.lastError);
      return;
    }

    const info = extractRendererStrings(gl);
    this.diagnostics.glVersion = info.glVersion;
    this.diagnostics.rendererName = info.rendererName;
    this.diagnostics.vendorName = info.vendorName;
    this.diagnostics.lastError = null;

    this.contextLost = false;
    this.configureRenderer(this.renderer);
    this.updateSize();
    this.diagnostics.status = 'restored';
    this.pendingRestoreFlag = true;
    this.events.onContextRestored();
  };

  private attachListeners(): void {
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.updateSize());
      this.resizeObserver.observe(this.canvas);
    }
    window.addEventListener('resize', this.handleWindowResize);
  }

  private readonly handleWindowResize = (): void => {
    this.updateSize();
  };

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
    window.removeEventListener('resize', this.handleWindowResize);
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}

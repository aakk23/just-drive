export interface WebGL2ProbeResult {
  supported: boolean;
  context: WebGL2RenderingContext | null;
  glVersion: string;
  rendererName: string;
  vendorName: string;
  reason: string | null;
}

interface DebugRendererInfoExtension {
  readonly UNMASKED_VENDOR_WEBGL: number;
  readonly UNMASKED_RENDERER_WEBGL: number;
}

export function extractRendererStrings(gl: WebGL2RenderingContext): {
  glVersion: string;
  rendererName: string;
  vendorName: string;
} {
  const glVersion = String(gl.getParameter(gl.VERSION) ?? 'WebGL2');
  let rendererName = String(gl.getParameter(gl.RENDERER) ?? 'unknown');
  let vendorName = String(gl.getParameter(gl.VENDOR) ?? 'unknown');

  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info') as DebugRendererInfoExtension | null;
    if (ext) {
      const unmaskedRenderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      const unmaskedVendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL);
      if (typeof unmaskedRenderer === 'string' && unmaskedRenderer.length > 0) {
        rendererName = unmaskedRenderer;
      }
      if (typeof unmaskedVendor === 'string' && unmaskedVendor.length > 0) {
        vendorName = unmaskedVendor;
      }
    }
  } catch {
    // Gracefully fall back to standard GL_RENDERER / GL_VENDOR when masked.
  }

  return { glVersion, rendererName, vendorName };
}

export function probeWebGL2(canvas: HTMLCanvasElement): WebGL2ProbeResult {
  if (typeof WebGL2RenderingContext === 'undefined') {
    return {
      supported: false,
      context: null,
      glVersion: 'none',
      rendererName: 'none',
      vendorName: 'none',
      reason: 'This browser does not expose WebGL2RenderingContext.',
    };
  }

  let gl: WebGL2RenderingContext | null;
  try {
    gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      supported: false,
      context: null,
      glVersion: 'none',
      rendererName: 'none',
      vendorName: 'none',
      reason: `Failed to acquire WebGL2 context: ${message}`,
    };
  }

  if (!gl) {
    return {
      supported: false,
      context: null,
      glVersion: 'none',
      rendererName: 'none',
      vendorName: 'none',
      reason: 'WebGL2 is unavailable or disabled in this browser or device.',
    };
  }

  const info = extractRendererStrings(gl);
  return {
    supported: true,
    context: gl,
    ...info,
    reason: null,
  };
}

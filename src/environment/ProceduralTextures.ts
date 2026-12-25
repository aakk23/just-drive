import * as THREE from 'three';

/**
 * Generates lightweight procedural canvas PBR maps (no external unverified assets,
 * instant boot, zero network cost, crisp WebGL2 mobile compatibility).
 */

export interface AsphaltTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  dispose(): void;
}

/**
 * Generates high-detail 1024×1024 tileable highway asphalt PBR textures:
 * - Multi-scale mineral aggregate grain & sparkling quartz flecks (kills flat plastic look!).
 * - Real tangent-space normalMap computed from the aggregate heightfield via Sobel filter.
 * - Subtle sealed hairline cracks, weathered longitudinal wear bands, and satin tire tracks.
 */
export function createAsphaltTextures(): AsphaltTextureSet {
  const size = 1024;
  const height = new Float32Array(size * size);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);
  const cData = cImg.data;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);
  const rData = rImg.data;

  const normCanvas = document.createElement('canvas');
  normCanvas.width = size;
  normCanvas.height = size;
  const nCtx = normCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(size, size);
  const nData = nImg.data;

  // Deterministic PRNG + tileable value noise for broad asphalt patching.
  let seed = 90017;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const hashP = (ix: number, iy: number, p: number): number => {
    const mx = ((ix % p) + p) % p;
    const my = ((iy % p) + p) % p;
    let h = Math.imul(mx, 374761393) ^ Math.imul(my, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const noiseP = (u: number, v: number, p: number): number => {
    const x = u * p;
    const y = v * p;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hashP(ix, iy, p);
    const b = hashP(ix + 1, iy, p);
    const c = hashP(ix, iy + 1, p);
    const d = hashP(ix + 1, iy + 1, p);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };

  // Smooth worn tire-track weight in both lanes (matches lane centers across 12 m road width).
  const trackWeights = new Float32Array(size);
  const trackPositions = [0.21, 0.36, 0.64, 0.79];
  for (let x = 0; x < size; x += 1) {
    const u = x / size;
    let tw = 0;
    for (const tx of trackPositions) {
      const d = (u - tx) / 0.055;
      tw = Math.max(tw, Math.exp(-d * d));
    }
    trackWeights[x] = tw;
  }

  // Pass 1: base mineral binder + calm multi-scale noise + tire-track roughness/color modulation.
  // Restrained pixel-level amplitude prevents grazing-angle mipmap flickering at highway speeds.
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const streak = noiseP(0.3, v, 6) * 0.5 + noiseP(0.7, v, 14) * 0.5;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = y * size + x;
      const p4 = idx * 4;
      const tw = trackWeights[x]!;

      const macro =
        noiseP(u, v, 6) * 0.50 +
        noiseP(u, v, 16) * 0.30 +
        noiseP(u, v, 40) * 0.20;
      const fineNoise = (rand() - 0.5) * 0.22;
      // Subtle lane-wear longitudinal micro-streaking
      const wearStreak = (noiseP(u * 4.0, v * 0.5, 28) - 0.5) * 0.11;

      const rawH = Math.max(0, Math.min(1, 0.50 + (macro - 0.5) * 0.30 + fineNoise + wearStreak * (0.4 + tw)));
      height[idx] = rawH * (1.0 - tw * 0.34) + 0.14 * tw;

      const baseLum = 45 + (macro - 0.5) * 26 + fineNoise * 34 + (streak - 0.5) * 9;
      const lum = Math.max(20, Math.min(120, baseLum * (1.0 - tw * 0.26)));
      cData[p4] = Math.round(lum * 0.94);
      cData[p4 + 1] = Math.round(lum * 0.99);
      cData[p4 + 2] = Math.min(255, Math.round(lum * 1.08));
      cData[p4 + 3] = 255;

      // Smooth worn tire-track roughness keeps diffused moonlight soft across lanes (no harsh glare strip).
      const coarseR = 222 + (rawH - 0.5) * 28;
      const trackR = 166 + (macro - 0.5) * 20;
      const rVal = Math.max(128, Math.min(252, Math.round(coarseR + (trackR - coarseR) * tw * 0.78)));
      rData[p4] = rVal;
      rData[p4 + 1] = rVal;
      rData[p4 + 2] = rVal;
      rData[p4 + 3] = 255;
    }
  }

  // Pass 2: sweet-spot aggregate grain (wider soft dots avoid 1px shimmer while reading clearly).
  const stampStone = (sx: number, sy: number, rad: number, dh: number, dc: number, dr: number) => {
    const rCeil = Math.ceil(rad);
    for (let dy = -rCeil; dy <= rCeil; dy += 1) {
      const py = (sy + dy + size) % size;
      for (let dx = -rCeil; dx <= rCeil; dx += 1) {
        if (dx * dx + dy * dy > rad * rad) continue;
        const px = (sx + dx + size) % size;
        const idx = py * size + px;
        const p4 = idx * 4;
        height[idx] = Math.max(0, Math.min(1, height[idx]! + dh));
        cData[p4] = Math.max(16, Math.min(148, cData[p4]! + dc));
        cData[p4 + 1] = Math.max(18, Math.min(154, cData[p4 + 1]! + dc));
        cData[p4 + 2] = Math.max(22, Math.min(164, cData[p4 + 2]! + dc));
        rData[p4] = Math.max(102, Math.min(252, rData[p4]! + dr));
        rData[p4 + 1] = rData[p4]!;
        rData[p4 + 2] = rData[p4]!;
      }
    }
  };

  for (let i = 0; i < 34000; i += 1) {
    const sx = Math.floor(rand() * size);
    const sy = Math.floor(rand() * size);
    const pick = rand();
    if (pick < 0.44) {
      stampStone(sx, sy, 0.78 + rand() * 0.72, -0.15, -14, 9);
    } else if (pick < 0.89) {
      stampStone(sx, sy, 0.78 + rand() * 0.82, 0.14, 15 + Math.floor(rand() * 8), 5);
    } else {
      stampStone(sx, sy, 0.72 + rand() * 0.62, 0.20, 26 + Math.floor(rand() * 10), -18);
    }
  }

  // Pass 3: small, subtle hairline cracks (keeps authentic wear without loud black lines).
  for (let c = 0; c < 10; c += 1) {
    let cx = rand() * size;
    let cy = rand() * size;
    let ang = rand() * Math.PI * 2;
    const steps = 20 + Math.floor(rand() * 28);
    for (let s = 0; s < steps; s += 1) {
      ang += (rand() - 0.5) * 0.45;
      cx = (cx + Math.cos(ang) * 1.5 + size) % size;
      cy = (cy + Math.sin(ang) * 1.5 + size) % size;
      const px = Math.floor(cx);
      const py = Math.floor(cy);
      stampStone(px, py, 0.72, -0.20, -15, -26);
    }
  }

  // Pass 4: balanced tangent-space normalMap strength.
  const strength = 2.05;
  for (let y = 0; y < size; y += 1) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x += 1) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const hL = height[y * size + xm]!;
      const hR = height[y * size + xp]!;
      const hD = height[ym * size + x]!;
      const hU = height[yp * size + x]!;
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);
      const p4 = (y * size + x) * 4;
      nData[p4] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      nData[p4 + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      nData[p4 + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      nData[p4 + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  const configure = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 8;
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    return tex;
  };

  const map = configure(colorCanvas, true);
  const roughnessMap = configure(roughCanvas, false);
  const normalMap = configure(normCanvas, false);

  return {
    map,
    roughnessMap,
    normalMap,
    dispose() {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

export function createShoulderTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#121821';
  ctx.fillRect(0, 0, size, size);

  let seed = 3141;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 8000; i += 1) {
    const v = 14 + Math.floor(rand() * 24);
    ctx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 7})`;
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRedReflectionTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(w / 2, h * 0.42, 4, w / 2, h * 0.48, w * 0.48);
  grad.addColorStop(0.0, 'rgba(255, 36, 48, 0.65)');
  grad.addColorStop(0.45, 'rgba(220, 20, 32, 0.25)');
  grad.addColorStop(1.0, 'rgba(180, 12, 20, 0.0)');
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1, 1.85);
  ctx.translate(-w / 2, -h / 2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTaillightHaloTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w * 0.48);
  grad.addColorStop(0.0, 'rgba(255, 42, 56, 0.90)');
  grad.addColorStop(0.45, 'rgba(255, 24, 36, 0.32)');
  grad.addColorStop(1.0, 'rgba(255, 16, 28, 0.0)');
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1, 0.52);
  ctx.translate(-w / 2, -h / 2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHeadlightCoronaTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 2, c, c, c * 0.96);
  grad.addColorStop(0.0, 'rgba(255, 252, 244, 1.0)');
  grad.addColorStop(0.18, 'rgba(232, 242, 255, 0.85)');
  grad.addColorStop(0.46, 'rgba(186, 214, 255, 0.28)');
  grad.addColorStop(1.0, 'rgba(150, 190, 245, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHeadlightGlowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  // Smooth radial-soft beam cone with zero hard front/side edge or bright bumper hotspot.
  const grad = ctx.createRadialGradient(w / 2, h * 0.92, 6, w / 2, h * 0.56, w * 0.48);
  grad.addColorStop(0.0, 'rgba(220, 236, 255, 0.28)');
  grad.addColorStop(0.42, 'rgba(195, 218, 255, 0.14)');
  grad.addColorStop(0.82, 'rgba(170, 200, 245, 0.04)');
  grad.addColorStop(1.0, 'rgba(160, 195, 240, 0.0)');
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1, 1.05);
  ctx.translate(-w / 2, -h / 2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMoonTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.46;

  // Deterministic 2D value noise + lightweight 4-octave fBM for realistic lunar highlands & maria.
  const hash2 = (ix: number, iy: number): number => {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  const noise2 = (x: number, y: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = smooth(x - ix);
    const fy = smooth(y - iy);
    const a = hash2(ix, iy);
    const b = hash2(ix + 1, iy);
    const c = hash2(ix, iy + 1);
    const d = hash2(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const fbm = (x: number, y: number): number => {
    let v = 0;
    let amp = 0.5;
    let freq = 1;
    for (let o = 0; o < 4; o += 1) {
      v += noise2(x * freq, y * freq) * amp;
      freq *= 2.04;
      amp *= 0.5;
    }
    return v;
  };

  // Approximate Earth-facing lunar maria (x, y, rx, ry, angle, depth)
  const maria = [
    [-0.30, -0.22, 0.34, 0.30, 0.2, 0.36], // Oceanus Procellarum / Imbrium
    [-0.14, -0.34, 0.24, 0.20, -0.3, 0.34], // Mare Imbrium
    [0.14, -0.24, 0.17, 0.15, 0.4, 0.31], // Mare Serenitatis
    [0.26, -0.02, 0.20, 0.17, -0.2, 0.32], // Mare Tranquillitatis
    [0.42, -0.14, 0.11, 0.12, 0.1, 0.28], // Mare Crisium
    [0.22, 0.20, 0.15, 0.12, 0.5, 0.25], // Mare Fecunditatis
    [-0.18, 0.16, 0.22, 0.14, -0.35, 0.24], // Mare Nubium / Humorum
  ] as const;

  // Deterministic crater catalog (small + medium + hero craters with sunlit rim)
  let seed = 82431;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const craters: Array<[number, number, number, number]> = [
    [-0.08, 0.44, 0.055, 0.26], // Tycho-like bright rim crater
    [-0.22, -0.03, 0.052, 0.22], // Copernicus-like crater
    [0.06, -0.06, 0.038, 0.18],
    [-0.42, 0.08, 0.044, 0.19],
    [0.34, 0.24, 0.042, 0.17],
  ];
  for (let i = 0; i < 42; i += 1) {
    const a = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * 0.84;
    const cr = 0.012 + Math.pow(rand(), 2.4) * 0.045;
    craters.push([Math.cos(a) * rad, Math.sin(a) * rad, cr, 0.10 + rand() * 0.12]);
  }

  const lumBuf = new Float32Array(size * size);
  const alphaBuf = new Uint8Array(size * size);

  for (let py = 0; py < size; py += 1) {
    const dy = (py - cy) / r;
    const dy2 = dy * dy;
    for (let px = 0; px < size; px += 1) {
      const dx = (px - cx) / r;
      const d2 = dx * dx + dy2;
      const pIdx = py * size + px;
      if (d2 > 1.016) continue;

      const dist = Math.sqrt(d2);
      alphaBuf[pIdx] = Math.round(Math.max(0, Math.min(1, (1.004 - dist) / 0.012)) * 255);

      // Spherical projection hint so features curve subtly near the limb
      const dz = Math.sqrt(Math.max(0.0, 1.0 - Math.min(1.0, d2)));
      const su = dx / (0.65 + dz * 0.35);
      const sv = dy / (0.65 + dz * 0.35);

      const n = fbm(su * 3.8 + 4.2, sv * 3.8 + 1.9);
      const fine = fbm(su * 13.5 + 11.1, sv * 13.5 + 7.3);

      let lum = 0.72 + (n - 0.5) * 0.22 + (fine - 0.5) * 0.10;

      // Maria basaltic basins
      let mariaAmt = 0;
      for (const [mx, my, rx, ry, ang, depth] of maria) {
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rxp = (dx - mx) * ca - (dy - my) * sa;
        const ryp = (dx - mx) * sa + (dy - my) * ca;
        const warp = (n - 0.5) * 0.36;
        const md = Math.hypot(rxp / rx, ryp / ry) + warp;
        if (md < 1.15) {
          const w = smooth(Math.max(0, Math.min(1, (1.15 - md) / 0.65)));
          mariaAmt = Math.max(mariaAmt, w * depth);
        }
      }
      lum *= 1.0 - mariaAmt;

      // Delicate Tycho ejecta brightening on upper-center-south crater
      const tychoDist = Math.hypot(dx + 0.08, dy - 0.44);
      if (tychoDist < 0.24) {
        lum += (1.0 - tychoDist / 0.24) * 0.06 * (0.6 + 0.4 * Math.sin(Math.atan2(dy - 0.44, dx + 0.08) * 9.0));
      }

      lumBuf[pIdx] = lum * (0.64 + 0.36 * Math.pow(dz, 0.52));
    }
  }

  // Stamp craters strictly inside their local bounding boxes (~15x faster than checking every pixel!).
  for (const [cxp, cyp, cr, strength] of craters) {
    const reach = cr * 1.55;
    const x0 = Math.max(0, Math.floor(cx + (cxp - reach) * r));
    const x1 = Math.min(size - 1, Math.ceil(cx + (cxp + reach) * r));
    const y0 = Math.max(0, Math.floor(cy + (cyp - reach) * r));
    const y1 = Math.min(size - 1, Math.ceil(cy + (cyp + reach) * r));
    for (let py = y0; py <= y1; py += 1) {
      const dy = (py - cy) / r;
      const cdy = dy - cyp;
      for (let px = x0; px <= x1; px += 1) {
        const pIdx = py * size + px;
        if (alphaBuf[pIdx] === 0) continue;
        const dx = (px - cx) / r;
        const cdx = dx - cxp;
        const cd = Math.hypot(cdx, cdy) / cr;
        if (cd >= 1.55) continue;
        if (cd < 0.88) {
          const bowl = 1.0 - cd / 0.88;
          const dirDot = (cdx * -0.55 + cdy * -0.55) / (cr * 0.9 + 0.0001);
          lumBuf[pIdx] = lumBuf[pIdx]! - strength * bowl * (0.35 + Math.max(-0.2, Math.min(0.45, dirDot * 0.35)));
        } else {
          const rim = Math.exp(-Math.pow((cd - 1.0) / 0.18, 2));
          const sunLit = 0.55 + 0.45 * Math.max(0, Math.min(1, (cdx * 0.6 + cdy * 0.6) / cr + 0.4));
          lumBuf[pIdx] = lumBuf[pIdx]! + strength * 0.46 * rim * sunLit;
        }
      }
    }
  }

  for (let i = 0; i < size * size; i += 1) {
    const a = alphaBuf[i]!;
    const idx = i * 4;
    if (a === 0) {
      data[idx] = 0;
      data[idx + 1] = 0;
      data[idx + 2] = 0;
      data[idx + 3] = 0;
      continue;
    }
    const lum = Math.max(0.20, Math.min(0.96, lumBuf[i]!));
    const b = Math.round(lum * 255);
    data[idx] = Math.round(b * 0.95);
    data[idx + 1] = Math.round(b * 0.97);
    data[idx + 2] = Math.min(255, Math.round(b * 1.03));
    data[idx + 3] = a;
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createMoonHaloTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, size * 0.08, c, c, c);
  grad.addColorStop(0.0, 'rgba(218, 232, 255, 0.46)');
  grad.addColorStop(0.22, 'rgba(176, 204, 245, 0.26)');
  grad.addColorStop(0.50, 'rgba(112, 148, 208, 0.10)');
  grad.addColorStop(0.78, 'rgba(72, 102, 162, 0.03)');
  grad.addColorStop(1.0, 'rgba(40, 65, 118, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMoonlitEnvTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#0a1324');
  grad.addColorStop(0.35, '#1d3150');
  grad.addColorStop(0.5, '#3b587d'); // cool horizon reflection band on sedan paint & damp asphalt
  grad.addColorStop(0.62, '#101826');
  grad.addColorStop(1.0, '#05080f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Wide, silky diffused atmospheric moon glow lobe (avoids harsh laser-like streak on asphalt)
  const mg = ctx.createRadialGradient(w * 0.56, h * 0.28, 6, w * 0.56, h * 0.28, 128);
  mg.addColorStop(0.0, 'rgba(218, 234, 255, 0.46)');
  mg.addColorStop(0.38, 'rgba(155, 192, 238, 0.24)');
  mg.addColorStop(0.72, 'rgba(90, 126, 178, 0.08)');
  mg.addColorStop(1.0, 'rgba(40, 68, 118, 0.0)');
  ctx.fillStyle = mg;
  ctx.fillRect(0, 0, w, h);

  // Subtle amber bounce from roadside guardrail reflectors (no streetlamps)
  const ag = ctx.createLinearGradient(0, h * 0.47, 0, h * 0.54);
  ag.addColorStop(0.0, 'rgba(245, 158, 11, 0.0)');
  ag.addColorStop(0.5, 'rgba(245, 158, 11, 0.11)');
  ag.addColorStop(1.0, 'rgba(245, 158, 11, 0.0)');
  ctx.fillStyle = ag;
  ctx.fillRect(0, h * 0.47, w, h * 0.07);

  const srcTex = new THREE.CanvasTexture(canvas);
  srcTex.mapping = THREE.EquirectangularReflectionMapping;
  srcTex.colorSpace = THREE.SRGBColorSpace;

  const envRT = pmrem.fromEquirectangular(srcTex);
  srcTex.dispose();
  pmrem.dispose();
  return envRT.texture;
}

export function createMistSpriteTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(120, 152, 192, 0.24)');
  grad.addColorStop(0.55, 'rgba(72, 104, 144, 0.10)');
  grad.addColorStop(1.0, 'rgba(30, 50, 80, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

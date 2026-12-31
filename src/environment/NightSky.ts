import * as THREE from 'three';
import { createMoonHaloTexture, createMoonTexture } from './ProceduralTextures.ts';
import type { Vec3 } from '../world/types.ts';

/** Unified moon direction so sky glow, moon disc, and DirectionalLight moonKey match 1:1. */
export const MOON_DIR = new THREE.Vector3(0.20, 0.30, -0.93).normalize();
export const MOUNTAIN_MOON_DIR = new THREE.Vector3(-0.26, 0.25, -0.93).normalize();
const MOON_DISTANCE = 620;

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * Ultra-fast hybrid sky fragment shader (zero per-pixel fBM noise!):
 * - Analytical zenith->violet->horizon gradient + moon scatter glow.
 * - 1 texture lookup for crisp tilted Milky Way band & dust rift.
 * - 1 scrolling tileable wispy cloud lookup backlit naturally around the moon.
 */
const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uMoonDir;
  uniform float uTime;
  uniform float uCloudCoverage;
  uniform float uMoonVis;
  uniform sampler2D uMilkyWayMap;
  uniform sampler2D uCloudMap;
  varying vec3 vWorldDir;

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, 0.0, 1.0);

    // Subtle realistic dark night gradient: midnight zenith -> faint indigo-violet -> cool slate horizon.
    vec3 zenith = vec3(0.010, 0.018, 0.044);
    vec3 midViolet = vec3(0.032, 0.040, 0.095);
    vec3 horizon = vec3(0.068, 0.106, 0.168);

    float hBand = smoothstep(0.0, 0.26, elev);
    float zBand = smoothstep(0.16, 0.88, elev);
    vec3 col = mix(horizon, midViolet, hBand);
    col = mix(col, zenith, zBand);

    // Soft atmospheric scatter haze & inner silver halo around the moon.
    float moonCos = max(dot(dir, uMoonDir), 0.0);
    float wideGlow = pow(moonCos, 4.5) * 0.12 * uMoonVis;
    float innerGlow = pow(moonCos, 28.0) * 0.27 * uMoonVis;
    col += vec3(0.46, 0.62, 0.88) * wideGlow;
    col += vec3(0.68, 0.80, 0.98) * innerGlow;

    // 1 texture sample for the subtle tilted Milky Way band.
    vec3 galNormal = normalize(vec3(0.74, 0.42, 0.52));
    float galSigned = dot(dir, galNormal);
    float galLon = atan(dot(dir, vec3(-0.67, 0.39, 0.63)), dot(dir, vec3(0.0, 0.78, -0.62))) * 0.1591549 + 0.5;
    float galLat = clamp(galSigned * 1.45 + 0.5, 0.0, 1.0);
    float galFade = smoothstep(0.04, 0.28, elev);
    vec3 mw = texture2D(uMilkyWayMap, vec2(galLon, galLat)).rgb;
    col += mw * galFade * uMoonVis * 0.88;

    // 1 texture sample for drifting wispy high-altitude clouds, backlit by nearby moonlight.
    vec2 cloudUv = dir.xz / (max(dir.y, 0.0) + 0.20) * 0.22 + vec2(uTime * 0.0022, uTime * 0.0011);
    float cloudMask = smoothstep(0.01, 0.18, elev);
    float cDensity = texture2D(uCloudMap, cloudUv).r;
    float clearThresh = mix(0.56, 0.18, clamp(uCloudCoverage, 0.0, 1.0));
    float clouds = smoothstep(clearThresh, clearThresh + 0.30, cDensity) * cloudMask;

    float cloudLit = pow(moonCos, 5.0) * 0.58 * uMoonVis;
    float cloudBright = 0.22 + cloudLit;
    vec3 cloudCol = mix(vec3(0.055, 0.080, 0.125), vec3(0.36, 0.45, 0.60), clamp(cloudBright, 0.0, 1.0));
    col = mix(col, cloudCol, clouds * mix(0.46, 0.78, clamp(uCloudCoverage, 0.0, 1.0)));

    // Gentle darkening below horizon edge.
    col *= mix(0.55, 1.0, smoothstep(-0.08, 0.04, dir.y));

    gl_FragColor = vec4(col, 1.0);
  }
`;

function createMilkyWayTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const hash2 = (ix: number, iy: number): number => {
    const mx = ((ix % 64) + 64) % 64;
    let h0 = Math.imul(mx, 374761393) ^ Math.imul(iy, 668265263);
    h0 = Math.imul(h0 ^ (h0 >>> 13), 1274126177);
    return ((h0 ^ (h0 >>> 16)) >>> 0) / 4294967295;
  };
  const noiseP = (x: number, y: number, period: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const x0 = ((ix % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const a = hash2(x0, iy);
    const b = hash2(x1, iy);
    const c = hash2(x0, iy + 1);
    const d = hash2(x1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };

  for (let y = 0; y < h; y += 1) {
    const v = y / (h - 1);
    const lat = (v - 0.5) * 2.0; // -1..1
    const band = Math.exp(-lat * lat * 5.2);
    for (let x = 0; x < w; x += 1) {
      const u = x / w;
      const n1 = noiseP(u * 8, v * 5 + 1.3, 8);
      const n2 = noiseP(u * 16, v * 10 + 4.7, 16);
      const n3 = noiseP(u * 32, v * 20 + 9.2, 32);
      const cloud = n1 * 0.55 + n2 * 0.3 + n3 * 0.15;
      const riftDist = lat + (n1 - 0.5) * 0.25;
      const rift = Math.exp(-riftDist * riftDist * 32.0) * (0.35 + 0.65 * n2);
      const amt = Math.max(0, band * (0.35 + 0.85 * cloud) * (1.0 - rift * 0.68));
      const idx = (y * w + x) * 4;
      data[idx] = Math.min(255, Math.round(amt * (58 + cloud * 38)));
      data[idx + 1] = Math.min(255, Math.round(amt * (68 + cloud * 42)));
      data[idx + 2] = Math.min(255, Math.round(amt * (112 + cloud * 58)));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  return tex;
}

function createTileableCloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const hash2 = (ix: number, iy: number, p: number): number => {
    const mx = ((ix % p) + p) % p;
    const my = ((iy % p) + p) % p;
    let h0 = Math.imul(mx, 374761393) ^ Math.imul(my, 668265263);
    h0 = Math.imul(h0 ^ (h0 >>> 13), 1274126177);
    return ((h0 ^ (h0 >>> 16)) >>> 0) / 4294967295;
  };
  const noiseT = (x: number, y: number, p: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, p);
    const b = hash2(ix + 1, iy, p);
    const c = hash2(ix, iy + 1, p);
    const d = hash2(ix + 1, iy + 1, p);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const d =
        noiseT(u * 4, v * 4, 4) * 0.50 +
        noiseT(u * 8, v * 8, 8) * 0.28 +
        noiseT(u * 16, v * 16, 16) * 0.14 +
        noiseT(u * 32, v * 32, 32) * 0.08;
      const val = Math.max(0, Math.min(255, Math.round(d * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aBrightness;
  attribute float aPhase;
  attribute float aSpeed;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uWeatherVis;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 dir = normalize(position);
    float horizonFade = smoothstep(0.03, 0.24, dir.y);
    // Ultra-subtle twinkling mostly noticeable on brighter stars.
    float twinkleAmp = mix(0.04, 0.13, clamp(aBrightness, 0.0, 1.0));
    float twinkle = 1.0 - twinkleAmp * (0.5 + 0.5 * sin(uTime * aSpeed + aPhase));

    vColor = aColor;
    vAlpha = aBrightness * horizonFade * twinkle * uWeatherVis;

    gl_PointSize = clamp(aSize * uPixelRatio, 1.0, 7.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.08, d);
    float glow = core * core;
    gl_FragColor = vec4(vColor, glow * vAlpha);
  }
`;

/**
 * Lightweight procedural night sky dome, detailed moon disc + soft atmospheric halo,
 * and non-uniform twinkling starfield (single draw call each; zero post-processing).
 */
export class NightSky {
  readonly skyDome: THREE.Mesh;
  readonly moonMesh: THREE.Mesh;
  readonly moonHalo: THREE.Mesh;
  readonly starPoints: THREE.Points;

  private readonly skyMat: THREE.ShaderMaterial;
  private readonly starMat: THREE.ShaderMaterial;
  private readonly moonMat: THREE.MeshBasicMaterial;
  private readonly haloMat: THREE.MeshBasicMaterial;
  private readonly moonTexture: THREE.CanvasTexture;
  private readonly haloTexture: THREE.CanvasTexture;
  private readonly milkyWayTexture: THREE.CanvasTexture;
  private readonly cloudTexture: THREE.CanvasTexture;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly moonDir = MOON_DIR.clone();
  private elapsedSec = 0;

  constructor(isMobileViewport: boolean) {
    this.moonTexture = createMoonTexture();
    this.haloTexture = createMoonHaloTexture();
    this.milkyWayTexture = createMilkyWayTexture();
    this.cloudTexture = createTileableCloudTexture();

    // 1. Procedural atmospheric sky dome with violet-indigo gradient, Milky Way, and moonlit clouds.
    const skyGeo = new THREE.SphereGeometry(760, 40, 24);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uMoonDir: { value: MOON_DIR.clone() },
        uTime: { value: 0 },
        uCloudCoverage: { value: 0.08 },
        uMoonVis: { value: 1.0 },
        uMilkyWayMap: { value: this.milkyWayTexture },
        uCloudMap: { value: this.cloudTexture },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyDome = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    this.geometries.push(skyGeo);

    // 2. Soft wide atmospheric moon halo + crisp detailed lunar disc.
    const haloGeo = new THREE.PlaneGeometry(302, 302);
    this.haloMat = new THREE.MeshBasicMaterial({
      map: this.haloTexture,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      fog: false,
      depthWrite: false,
    });
    this.moonHalo = new THREE.Mesh(haloGeo, this.haloMat);
    this.moonHalo.frustumCulled = false;
    this.moonHalo.renderOrder = -8;
    this.geometries.push(haloGeo);

    const moonGeo = new THREE.PlaneGeometry(66, 66);
    this.moonMat = new THREE.MeshBasicMaterial({
      map: this.moonTexture,
      transparent: true,
      opacity: 0.96,
      fog: false,
      depthWrite: false,
    });
    this.moonMesh = new THREE.Mesh(moonGeo, this.moonMat);
    this.moonMesh.frustumCulled = false;
    this.moonMesh.renderOrder = -7;
    this.geometries.push(moonGeo);

    // 3. Rich non-uniform starfield (clustered gently along the Milky Way band).
    const starCount = isMobileViewport ? 1400 : 2200;
    const starGeo = this.buildStarfieldGeometry(starCount);
    this.starMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
        uWeatherVis: { value: 1.0 },
      },
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      transparent: true,
      blending: THREE.AdditiveBlending,
      fog: false,
      depthWrite: false,
    });
    this.starPoints = new THREE.Points(starGeo, this.starMat);
    this.starPoints.frustumCulled = false;
    this.starPoints.renderOrder = -9;
    this.geometries.push(starGeo);

    this.followPosition(0, 0, 0);
  }

  addToScene(scene: THREE.Scene): void {
    scene.add(this.skyDome, this.starPoints, this.moonHalo, this.moonMesh);
  }

  setMoonDir(dir: THREE.Vector3): void {
    this.moonDir.copy(dir).normalize();
    this.skyMat.uniforms.uMoonDir!.value.copy(this.moonDir);
  }

  followPosition(x: number, y: number, z: number): void {
    this.skyDome.position.set(x, y * 0.25, z);
    this.starPoints.position.set(x, y * 0.25, z);

    const mx = x + this.moonDir.x * MOON_DISTANCE;
    const my = y + this.moonDir.y * MOON_DISTANCE;
    const mz = z + this.moonDir.z * MOON_DISTANCE;
    this.moonMesh.position.set(mx, my, mz);
    this.moonMesh.lookAt(x, y + 2, z);
    this.moonHalo.position.set(mx, my, mz - 1.5);
    this.moonHalo.lookAt(x, y + 2, z);
  }

  update(
    dt: number,
    cloudCoverage: number,
    moonVis: number,
    pixelRatio: number,
    fogSuppress = 0,
  ): void {
    this.elapsedSec += dt;
    const vis = Math.max(0, Math.min(1, 1 - fogSuppress));
    const effectiveMoonVis = moonVis * vis;
    this.skyMat.uniforms.uTime!.value = this.elapsedSec;
    this.skyMat.uniforms.uCloudCoverage!.value = Math.min(1, cloudCoverage + fogSuppress * 0.8);
    this.skyMat.uniforms.uMoonVis!.value = effectiveMoonVis;

    this.starMat.uniforms.uTime!.value = this.elapsedSec;
    this.starMat.uniforms.uPixelRatio!.value = Math.min(Math.max(pixelRatio, 1), 2);
    this.starMat.uniforms.uWeatherVis!.value = effectiveMoonVis;

    this.moonMat.opacity = 0.96 * effectiveMoonVis;
    this.haloMat.opacity = 0.92 * effectiveMoonVis;
  }

  applyRebaseShift(delta: Vec3): void {
    this.skyDome.position.x += delta.x;
    this.skyDome.position.z += delta.z;
    this.starPoints.position.x += delta.x;
    this.starPoints.position.z += delta.z;
    this.moonMesh.position.x += delta.x;
    this.moonMesh.position.z += delta.z;
    this.moonHalo.position.x += delta.x;
    this.moonHalo.position.z += delta.z;
  }

  handleContextRestored(): void {
    this.moonTexture.needsUpdate = true;
    this.haloTexture.needsUpdate = true;
    this.milkyWayTexture.needsUpdate = true;
    this.cloudTexture.needsUpdate = true;
    this.skyMat.needsUpdate = true;
    this.starMat.needsUpdate = true;
    this.moonMat.needsUpdate = true;
    this.haloMat.needsUpdate = true;
  }

  dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    this.geometries.length = 0;
    this.moonTexture.dispose();
    this.haloTexture.dispose();
    this.milkyWayTexture.dispose();
    this.cloudTexture.dispose();
    this.skyMat.dispose();
    this.starMat.dispose();
    this.moonMat.dispose();
    this.haloMat.dispose();
  }

  private buildStarfieldGeometry(starCount: number): THREE.BufferGeometry {
    const positions = new Float32Array(starCount * 3);
    const sizes = new Float32Array(starCount);
    const brightnesses = new Float32Array(starCount);
    const phases = new Float32Array(starCount);
    const speeds = new Float32Array(starCount);
    const colors = new Float32Array(starCount * 3);

    // Galactic plane basis (matches SKY_FRAGMENT_SHADER galNormal = (0.74, 0.42, 0.52))
    const galNormal = new THREE.Vector3(0.74, 0.42, 0.52).normalize();
    const galU = new THREE.Vector3(0.0, 0.78, -0.62).normalize();
    const galV = new THREE.Vector3().crossVectors(galNormal, galU).normalize();
    const tmp = new THREE.Vector3();

    const palette = [
      new THREE.Color('#bfd7ff'), // cool blue-white
      new THREE.Color('#e6f0ff'), // soft ice-white
      new THREE.Color('#ffffff'), // pure starlight
      new THREE.Color('#fff2d6'), // pale warm cream
      new THREE.Color('#ffd8a8'), // subtle amber tint
    ];

    let seed = 421907;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const r = 710;
    for (let i = 0; i < starCount; i += 1) {
      if (i < starCount * 0.42) {
        // Cluster ~42% of stars gently along the Milky Way band.
        const theta = rand() * Math.PI * 2;
        const spread = (rand() + rand() + rand() - 1.5) * 0.34;
        tmp
          .copy(galU)
          .multiplyScalar(Math.cos(theta))
          .addScaledVector(galV, Math.sin(theta))
          .addScaledVector(galNormal, spread)
          .normalize();
        if (tmp.y < 0.02) tmp.y = Math.abs(tmp.y) + 0.04;
        tmp.normalize();
      } else {
        // Natural full-hemisphere distribution above the horizon.
        const theta = rand() * Math.PI * 2;
        const phi = Math.acos(0.02 + rand() * 0.98);
        tmp.set(
          Math.sin(phi) * Math.cos(theta),
          Math.cos(phi),
          Math.sin(phi) * Math.sin(theta),
        );
      }

      positions[i * 3] = tmp.x * r;
      positions[i * 3 + 1] = tmp.y * r;
      positions[i * 3 + 2] = tmp.z * r;

      // Power-law size/brightness: mostly fine pinpoint stars, ~2% bright hero stars.
      const p = rand();
      const isHero = p > 0.982;
      const isMed = p > 0.86;
      sizes[i] = isHero
        ? 3.4 + rand() * 1.6
        : isMed
          ? 2.2 + rand() * 0.9
          : 1.15 + rand() * 0.85;
      brightnesses[i] = isHero
        ? 0.90 + rand() * 0.10
        : isMed
          ? 0.54 + rand() * 0.30
          : 0.26 + rand() * 0.34;
      phases[i] = rand() * Math.PI * 2;
      speeds[i] = 0.35 + rand() * 0.72;

      const cPick = rand();
      const col =
        cPick < 0.28
          ? palette[0]!
          : cPick < 0.56
            ? palette[1]!
            : cPick < 0.78
              ? palette[2]!
              : cPick < 0.92
                ? palette[3]!
                : palette[4]!;
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aBrightness', new THREE.BufferAttribute(brightnesses, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    return geo;
  }
}

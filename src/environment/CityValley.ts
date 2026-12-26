import * as THREE from 'three';
import { createSeededRandom } from '../world/RoadSpline.ts';
import type { Vec3 } from '../world/types.ts';

const CITY_TILE_M = 340;
const VALLEY_DROP_M = 42;

function createNightCityTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = createSeededRandom(20261226);

  // Dark midnight valley floor
  ctx.fillStyle = '#03060d';
  ctx.fillRect(0, 0, size, size);

  // Soft warm ambient urban glow pools simulating light pollution mist
  for (let i = 0; i < 18; i += 1) {
    const gx = rand() * size;
    const gy = rand() * size;
    const gr = 95 + rand() * 210;
    const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    const cool = rand() < 0.22;
    grad.addColorStop(0, cool ? 'rgba(95, 148, 220, 0.24)' : 'rgba(255, 168, 72, 0.28)');
    grad.addColorStop(0.55, cool ? 'rgba(40, 72, 130, 0.10)' : 'rgba(180, 96, 38, 0.11)');
    grad.addColorStop(1, 'rgba(3, 6, 13, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  // Orthogonal avenue grid with warm sodium-vapor & crisp LED corridors
  const step = 64;
  for (let g = 0; g < size; g += step) {
    const isMajor = g % 128 === 0;
    const col = isMajor
      ? rand() < 0.72
        ? 'rgba(255, 198, 118, 0.62)'
        : 'rgba(210, 232, 255, 0.52)'
      : 'rgba(255, 174, 92, 0.28)';
    ctx.fillStyle = col;
    const w = isMajor ? 2.6 : 1.3;
    ctx.fillRect(g, 0, w, size);
    ctx.fillRect(0, g, size, w);

    // Streetlight bead dots along major avenues
    if (isMajor) {
      for (let p = 0; p < size; p += 11) {
        const bright = 0.55 + rand() * 0.45;
        ctx.fillStyle = rand() < 0.78
          ? `rgba(255, 222, 158, ${bright.toFixed(2)})`
          : `rgba(225, 240, 255, ${bright.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(g + 1.3, p + rand() * 3, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(p + rand() * 3, g + 1.3, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Sweeping glowing diagonal highway arteries (expressways weaving through the valley)
  for (let h = 0; h < 4; h += 1) {
    ctx.save();
    ctx.strokeStyle = h % 2 === 0 ? 'rgba(255, 206, 132, 0.65)' : 'rgba(255, 136, 98, 0.44)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    const yBase = (h * size) / 4 + 90;
    ctx.moveTo(0, yBase);
    for (let x = 0; x <= size; x += 32) {
      ctx.lineTo(x, yBase + Math.sin((x / size) * Math.PI * 2 + h) * 58);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Dense sparkling city block lights (tungsten amber, cool white LED, rare cyan/red neon)
  for (let i = 0; i < 6200; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = rand();
    let color: string;
    if (r < 0.52) {
      color = `rgba(255, ${182 + Math.floor(rand() * 55)}, ${96 + Math.floor(rand() * 75)}, ${(0.45 + rand() * 0.52).toFixed(2)})`;
    } else if (r < 0.88) {
      color = `rgba(${210 + Math.floor(rand() * 45)}, ${226 + Math.floor(rand() * 29)}, 255, ${(0.4 + rand() * 0.55).toFixed(2)})`;
    } else if (r < 0.95) {
      color = `rgba(110, 215, 255, ${(0.5 + rand() * 0.45).toFixed(2)})`;
    } else {
      color = `rgba(255, 96, 86, ${(0.52 + rand() * 0.42).toFixed(2)})`;
    }
    const sz = rand() < 0.16 ? 2.6 : rand() < 0.55 ? 1.7 : 1.1;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, sz, sz);
  }

  // Bright downtown cluster highlights
  for (let c = 0; c < 420; c += 1) {
    const cx = 360 + (rand() - 0.5) * 320;
    const cy = 512 + (rand() - 0.5) * 360;
    ctx.fillStyle = rand() < 0.65 ? 'rgba(255, 240, 200, 0.9)' : 'rgba(220, 240, 255, 0.92)';
    const sz = 1.6 + rand() * 2.4;
    ctx.fillRect(cx, cy, sz, sz);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5.5, 6.2);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  return tex;
}

function createSkyscraperWindowTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = createSeededRandom(481516);

  // Dark silhouette steel/glass tower base
  ctx.fillStyle = '#060a14';
  ctx.fillRect(0, 0, w, h);

  const cols = 10;
  const rows = 28;
  const cw = w / cols;
  const rh = h / rows;

  for (let r = 1; r < rows - 1; r += 1) {
    // Whole-floor strips occasionally lit (office floors)
    const floorChance = rand() < 0.25 ? 0.72 : 0.30;
    for (let c = 1; c < cols - 1; c += 1) {
      if (rand() < floorChance) {
        const warm = rand() < 0.62;
        const alpha = 0.55 + rand() * 0.45;
        ctx.fillStyle = warm
          ? `rgba(255, 214, 146, ${alpha.toFixed(2)})`
          : `rgba(196, 224, 255, ${alpha.toFixed(2)})`;
        ctx.fillRect(c * cw + 1.5, r * rh + 1.5, cw - 3, rh - 3.2);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createUrbanGlowTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Horizontal warm-amber light pollution band fading softly into midnight blue
  const gradV = ctx.createLinearGradient(0, h, 0, 0);
  gradV.addColorStop(0, 'rgba(255, 162, 74, 0.34)');
  gradV.addColorStop(0.28, 'rgba(210, 128, 78, 0.16)');
  gradV.addColorStop(0.62, 'rgba(54, 78, 126, 0.06)');
  gradV.addColorStop(1, 'rgba(6, 12, 24, 0)');
  ctx.fillStyle = gradV;
  ctx.fillRect(0, 0, w, h);

  // Stronger bright core at the middle of the western city view
  const core = ctx.createRadialGradient(w * 0.5, h * 0.92, 0, w * 0.5, h * 0.92, w * 0.34);
  core.addColorStop(0, 'rgba(255, 206, 134, 0.28)');
  core.addColorStop(0.5, 'rgba(255, 150, 72, 0.10)');
  core.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Towering jagged mountain peak wall framing the East (+X) cliffside horizon.
 */
function buildEastPeakArcGeometry(): THREE.BufferGeometry {
  const segs = 96;
  const radius = 290;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rand = createSeededRandom(900123);

  const colLow = new THREE.Color('#070d18');
  const colHigh = new THREE.Color('#19283e');

  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    // Span from North-North-West through East to South-South-West so peaks frame the cliffside!
    const angle = -Math.PI * 0.56 + t * Math.PI * 1.12;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const edgeFade = Math.sin(t * Math.PI);
    const h =
      edgeFade *
      (78 +
        Math.abs(Math.sin(t * 17.3 + 0.8)) * 54 +
        Math.abs(Math.cos(t * 9.1 - 0.5)) * 38 +
        rand() * 14);
    const base = -85;
    positions.push(x, base, z, x, base + h, z);
    colors.push(colLow.r, colLow.g, colLow.b, colHigh.r, colHigh.g, colHigh.b);
    if (i < segs) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Panoramic Night City Valley overlook for the Mountain Pass scenery:
 * - World-anchored scrolling glowing city grid far below the West (-X) guardrail.
 * - Instanced 3D skyscraper skyline with lit window grids + pulsing aviation beacons.
 * - Soft warm light-pollution haze arc above the western horizon.
 * - Towering jagged alpine peaks framing the East (+X) mountain cliffside.
 */
export class CityValley {
  readonly group = new THREE.Group();

  private readonly cityTex: THREE.CanvasTexture;
  private readonly windowTex: THREE.CanvasTexture;
  private readonly glowTex: THREE.CanvasTexture;
  private readonly cityPlane: THREE.Mesh;
  private readonly towerMesh: THREE.InstancedMesh;
  private readonly beaconMesh: THREE.InstancedMesh;
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private readonly glowArc: THREE.Mesh;
  private readonly eastPeaks: THREE.Mesh;
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];

  private elapsedS = 0;

  constructor() {
    this.group.visible = false;

    this.cityTex = createNightCityTexture();
    this.windowTex = createSkyscraperWindowTexture();
    this.glowTex = createUrbanGlowTexture();

    // 1. Massive glowing city valley floor spanning the West (-X) hemisphere & ahead-left under the moon
    const planeGeo = new THREE.PlaneGeometry(1400, 1600);
    planeGeo.rotateX(-Math.PI / 2);
    const planeMat = new THREE.MeshBasicMaterial({
      map: this.cityTex,
      color: '#ffe8c2',
      fog: true,
    });
    this.ownedGeos.push(planeGeo);
    this.ownedMats.push(planeMat);
    this.cityPlane = new THREE.Mesh(planeGeo, planeMat);
    this.cityPlane.position.set(-660, -VALLEY_DROP_M, -120);
    this.cityPlane.frustumCulled = false;

    // 2. Dense miniature 3D distant skyline placed INSIDE skyDome (r < 385 m) & camera far (650 m)!
    const rand = createSeededRandom(20260718);
    const towerCount = 220;
    const beaconCount = 42;
    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    const towerMat = new THREE.MeshBasicMaterial({
      map: this.windowTex,
      color: '#d4e2f8',
      fog: true,
    });
    this.towerMesh = new THREE.InstancedMesh(towerGeo, towerMat, towerCount);
    this.towerMesh.frustumCulled = false;

    const beaconGeo = new THREE.SphereGeometry(0.95, 6, 6);
    this.beaconMat = new THREE.MeshBasicMaterial({
      color: '#ff4242',
      fog: false,
    });
    this.beaconMesh = new THREE.InstancedMesh(beaconGeo, this.beaconMat, beaconCount);
    this.beaconMesh.frustumCulled = false;
    this.ownedGeos.push(towerGeo, beaconGeo);
    this.ownedMats.push(towerMat, this.beaconMat);

    const dummy = new THREE.Object3D();
    let beaconsPlaced = 0;
    for (let i = 0; i < towerCount; i += 1) {
      // Sweep a wide panoramic crescent from left (-X) straight toward ahead-left (-Z, beneath the moon!)
      const theta = Math.PI * (0.54 + rand() * 0.38); // ~97°..166° (strictly West/ahead-left, never behind cliff!)
      const dist = 165 + Math.pow(rand(), 0.72) * 195; // 165..360 m (always inside camera & sky dome!)
      const tx = Math.sin(theta) * dist * -1; // negative X (West)
      const tz = Math.cos(theta) * dist; // negative Z (ahead)
      const isHero = rand() < 0.22;
      const w = isHero ? 8 + rand() * 7 : 5 + rand() * 7;
      const d = isHero ? 8 + rand() * 7 : 5 + rand() * 7;
      const h = isHero ? 26 + rand() * 28 : 9 + rand() * 18;

      dummy.position.set(tx, -VALLEY_DROP_M + h * 0.5, tz);
      dummy.rotation.set(0, rand() * Math.PI * 0.5, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      this.towerMesh.setMatrixAt(i, dummy.matrix);

      if (isHero && beaconsPlaced < beaconCount) {
        dummy.position.set(tx, -VALLEY_DROP_M + h + 1.2, tz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        this.beaconMesh.setMatrixAt(beaconsPlaced, dummy.matrix);
        beaconsPlaced += 1;
      }
    }
    this.beaconMesh.count = beaconsPlaced;
    this.towerMesh.instanceMatrix.needsUpdate = true;
    this.beaconMesh.instanceMatrix.needsUpdate = true;

    // 3. Soft warm city horizon light-pollution glow arc (West side)
    const glowGeo = new THREE.CylinderGeometry(355, 355, 118, 48, 1, true, Math.PI * 0.08, Math.PI * 0.84);
    glowGeo.rotateY(Math.PI); // Center open face on West (-X)
    const glowMat = new THREE.MeshBasicMaterial({
      map: this.glowTex,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.ownedGeos.push(glowGeo);
    this.ownedMats.push(glowMat);
    this.glowArc = new THREE.Mesh(glowGeo, glowMat);
    this.glowArc.position.set(0, -14, 0);
    this.glowArc.renderOrder = -1;

    // 4. Jagged East alpine peak range framing the mountain cliffside
    const peakGeo = buildEastPeakArcGeometry();
    const peakMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      fog: true,
    });
    this.ownedGeos.push(peakGeo);
    this.ownedMats.push(peakMat);
    this.eastPeaks = new THREE.Mesh(peakGeo, peakMat);

    this.group.add(this.cityPlane, this.towerMesh, this.beaconMesh, this.glowArc, this.eastPeaks);
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  /**
   * Keeps the sprawling valley anchored beneath the climbing mountain pass while scrolling
   * the city light grid in world space so motion parallax feels authentic during hairpins!
   */
  update(localPos: Vec3, logicalPos: Vec3, dt: number): void {
    if (!this.group.visible) {
      return;
    }
    this.elapsedS += Math.min(0.1, Math.max(0, dt));

    // Anchor valley drop below current mountain altitude so the city never sinks out of fog.
    this.group.position.set(localPos.x, localPos.y, localPos.z);

    // Scroll city carpet UVs opposite logical XZ motion (keeps city fixed on the ground below!)
    this.cityTex.offset.set(logicalPos.x / CITY_TILE_M, -logicalPos.z / CITY_TILE_M);

    // Slow realistic pulsing red aviation beacons atop downtown towers
    const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(this.elapsedS * 2.4));
    this.beaconMat.color.setRGB(1.0 * pulse, 0.22 * pulse, 0.20 * pulse);
  }

  dispose(): void {
    this.cityTex.dispose();
    this.windowTex.dispose();
    this.glowTex.dispose();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}

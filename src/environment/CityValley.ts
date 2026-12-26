import * as THREE from 'three';
import { createSeededRandom } from '../world/RoadSpline.ts';
import type { Vec3 } from '../world/types.ts';

const TILE_SIZE_M = 340;
const VALLEY_DROP_M = 46;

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
  for (let i = 0; i < 16; i += 1) {
    const gx = rand() * size;
    const gy = rand() * size;
    const gr = 95 + rand() * 195;
    const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    const cool = rand() < 0.22;
    grad.addColorStop(0, cool ? 'rgba(95, 148, 220, 0.24)' : 'rgba(255, 168, 72, 0.28)');
    grad.addColorStop(0.55, cool ? 'rgba(40, 72, 130, 0.10)' : 'rgba(180, 96, 38, 0.11)');
    grad.addColorStop(1, 'rgba(3, 6, 13, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  // Orthogonal avenue grid with warm sodium-vapor & crisp LED corridors
  const step = 128;
  for (let g = 0; g < size; g += step) {
    ctx.fillStyle = 'rgba(255, 200, 118, 0.56)';
    ctx.fillRect(g, 0, 2.8, size);
    ctx.fillRect(0, g, size, 2.8);

    // Streetlight bead dots along major avenues
    for (let p = 0; p < size; p += 16) {
      const bright = 0.55 + rand() * 0.45;
      ctx.fillStyle = rand() < 0.78
        ? `rgba(255, 224, 160, ${bright.toFixed(2)})`
        : `rgba(225, 240, 255, ${bright.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(g + 1.4, p + 4, 1.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p + 4, g + 1.4, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Secondary cross streets
  for (let g = 64; g < size; g += 128) {
    ctx.fillStyle = 'rgba(255, 174, 92, 0.24)';
    ctx.fillRect(g, 0, 1.4, size);
    ctx.fillRect(0, g, size, 1.4);
  }

  // Dense sparkling city block lights (tungsten amber, cool white LED, subtle neon)
  for (let i = 0; i < 6500; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = rand();
    let color: string;
    if (r < 0.54) {
      color = `rgba(255, ${184 + Math.floor(rand() * 52)}, ${96 + Math.floor(rand() * 72)}, ${(0.46 + rand() * 0.52).toFixed(2)})`;
    } else if (r < 0.88) {
      color = `rgba(${210 + Math.floor(rand() * 45)}, ${226 + Math.floor(rand() * 29)}, 255, ${(0.42 + rand() * 0.54).toFixed(2)})`;
    } else if (r < 0.95) {
      color = `rgba(110, 215, 255, ${(0.5 + rand() * 0.45).toFixed(2)})`;
    } else {
      color = `rgba(255, 96, 86, ${(0.52 + rand() * 0.42).toFixed(2)})`;
    }
    const sz = rand() < 0.16 ? 2.6 : rand() < 0.55 ? 1.8 : 1.1;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, sz, sz);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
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

  ctx.fillStyle = '#060a14';
  ctx.fillRect(0, 0, w, h);

  const cols = 10;
  const rows = 28;
  const cw = w / cols;
  const rh = h / rows;

  for (let r = 1; r < rows - 1; r += 1) {
    const floorChance = rand() < 0.26 ? 0.72 : 0.30;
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

  const gradV = ctx.createLinearGradient(0, h, 0, 0);
  gradV.addColorStop(0, 'rgba(255, 162, 74, 0.30)');
  gradV.addColorStop(0.28, 'rgba(210, 128, 78, 0.14)');
  gradV.addColorStop(0.62, 'rgba(54, 78, 126, 0.05)');
  gradV.addColorStop(1, 'rgba(6, 12, 24, 0)');
  ctx.fillStyle = gradV;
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
  const radius = 560;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rand = createSeededRandom(900123);

  const colLow = new THREE.Color('#070d18');
  const colHigh = new THREE.Color('#19283e');

  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    const angle = -Math.PI * 0.56 + t * Math.PI * 1.12;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const edgeFade = Math.sin(t * Math.PI);
    const h =
      edgeFade *
      (135 +
        Math.abs(Math.sin(t * 17.3 + 0.8)) * 96 +
        Math.abs(Math.cos(t * 9.1 - 0.5)) * 68 +
        rand() * 24);
    const base = -140;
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
 * Generates one rigid tile containing BOTH the city ground carpet AND the 3D skyscrapers +
 * aviation beacons anchored directly to its street blocks (zero sliding / parallax mismatch!).
 */
interface TileBlueprint {
  towerMatrices: THREE.Matrix4[];
  beaconMatrices: THREE.Matrix4[];
}

function buildCityTileBlueprint(allowTallSkyscrapers: boolean): TileBlueprint {
  const rand = createSeededRandom(allowTallSkyscrapers ? 20260718 : 20260719);
  const towerMatrices: THREE.Matrix4[] = [];
  const beaconMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  // Align buildings neatly inside the 8x8 city block grid matching createNightCityTexture()!
  const cells = 8;
  const cellSize = TILE_SIZE_M / cells;

  for (let gx = 0; gx < cells; gx += 1) {
    for (let gz = 0; gz < cells; gz += 1) {
      if (rand() < 0.30) {
        continue;
      }
      const count = rand() < 0.45 ? 2 : 1;
      for (let k = 0; k < count; k += 1) {
        const cx = (gx + 0.25 + rand() * 0.5) * cellSize - TILE_SIZE_M * 0.5;
        const cz = (gz + 0.25 + rand() * 0.5) * cellSize - TILE_SIZE_M * 0.5;
        // Keep the Eastmost 120 m of skyline tiles low-rise so NO tall tower can ever sit near the road!
        const safeForTall = allowTallSkyscrapers && cx < TILE_SIZE_M * 0.5 - 120;
        const isHero = safeForTall && rand() < 0.22;
        const w = isHero ? 10 + rand() * 9 : 6 + rand() * 8;
        const d = isHero ? 10 + rand() * 9 : 6 + rand() * 8;
        // Low-rise cap (<= 18 m) keeps roofs >= 28 m safely below the mountain road & cliff!
        const h = isHero
          ? 28 + rand() * 32
          : safeForTall
            ? 8 + rand() * 20
            : 6 + rand() * 12;

        dummy.position.set(cx, h * 0.5, cz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(w, h, d);
        dummy.updateMatrix();
        towerMatrices.push(dummy.matrix.clone());

        if (isHero) {
          dummy.position.set(cx, h + 1.2, cz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          beaconMatrices.push(dummy.matrix.clone());
        }
      }
    }
  }

  return { towerMatrices, beaconMatrices };
}

/**
 * World-anchored infinite Night City Valley overlook for Mountain Pass:
 * - Renders a repeating rigid grid of city tiles (ground streets + skyscrapers + red beacons
 *   locked in ONE coordinate frame per tile so buildings NEVER slide across the ground!).
 * - Spans the entire West (-X) hemisphere from North-West to South-West so BOTH directions
 *   after every 180° U-turn hairpin overlook a full glowing metropolis skyline!
 */
export class CityValley {
  readonly group = new THREE.Group();

  private readonly cityTex: THREE.CanvasTexture;
  private readonly windowTex: THREE.CanvasTexture;
  private readonly glowTex: THREE.CanvasTexture;
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private readonly glowArc: THREE.Mesh;
  private readonly eastPeaks: THREE.Mesh;
  private readonly worldTileLayer = new THREE.Group();
  private readonly tiles: Array<{ gx: number; gz: number; group: THREE.Group }> = [];
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];

  private elapsedS = 0;

  constructor() {
    this.group.visible = false;

    this.cityTex = createNightCityTexture();
    this.windowTex = createSkyscraperWindowTexture();
    this.glowTex = createUrbanGlowTexture();

    const planeGeo = new THREE.PlaneGeometry(TILE_SIZE_M, TILE_SIZE_M);
    planeGeo.rotateX(-Math.PI / 2);
    const planeMat = new THREE.MeshBasicMaterial({
      map: this.cityTex,
      color: '#ffe8c2',
      fog: true,
    });

    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    const towerMat = new THREE.MeshBasicMaterial({
      map: this.windowTex,
      color: '#d4e2f8',
      fog: true,
    });

    const beaconGeo = new THREE.SphereGeometry(1.0, 6, 6);
    this.beaconMat = new THREE.MeshBasicMaterial({
      color: '#ff4242',
      fog: false,
    });

    this.ownedGeos.push(planeGeo, towerGeo, beaconGeo);
    this.ownedMats.push(planeMat, towerMat, this.beaconMat);

    const skylineBlueprint = buildCityTileBlueprint(true);
    const nearBlueprint = buildCityTileBlueprint(false);

    // Rigid 3×4 grid of city tiles spanning West (-X) seamlessly from North-West to South-West!
    // Every tile locks its ground carpet, buildings, and beacons together as ONE solid object!
    for (let gx = -2; gx <= 0; gx += 1) {
      const bp = gx < 0 ? skylineBlueprint : nearBlueprint;
      for (let gz = -2; gz <= 1; gz += 1) {
        const tileGroup = new THREE.Group();
        const ground = new THREE.Mesh(planeGeo, planeMat);
        tileGroup.add(ground);

        const towers = new THREE.InstancedMesh(towerGeo, towerMat, bp.towerMatrices.length);
        towers.frustumCulled = false;
        for (let i = 0; i < bp.towerMatrices.length; i += 1) {
          towers.setMatrixAt(i, bp.towerMatrices[i]!);
        }
        towers.instanceMatrix.needsUpdate = true;
        tileGroup.add(towers);

        if (bp.beaconMatrices.length > 0) {
          const beacons = new THREE.InstancedMesh(
            beaconGeo,
            this.beaconMat,
            bp.beaconMatrices.length,
          );
          beacons.frustumCulled = false;
          for (let i = 0; i < bp.beaconMatrices.length; i += 1) {
            beacons.setMatrixAt(i, bp.beaconMatrices[i]!);
          }
          beacons.instanceMatrix.needsUpdate = true;
          tileGroup.add(beacons);
        }

        this.worldTileLayer.add(tileGroup);
        this.tiles.push({ gx, gz, group: tileGroup });
      }
    }

    // Soft warm city horizon light-pollution glow arc (West side)
    const glowGeo = new THREE.CylinderGeometry(
      620,
      620,
      195,
      48,
      1,
      true,
      Math.PI * 0.06,
      Math.PI * 0.88,
    );
    glowGeo.rotateY(Math.PI);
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
    this.glowArc.position.set(0, -18, 0);
    this.glowArc.renderOrder = -1;

    // Towering East alpine peak range framing the mountain cliffside
    const peakGeo = buildEastPeakArcGeometry();
    const peakMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      fog: true,
    });
    this.ownedGeos.push(peakGeo);
    this.ownedMats.push(peakMat);
    this.eastPeaks = new THREE.Mesh(peakGeo, peakMat);

    this.group.add(this.worldTileLayer, this.glowArc, this.eastPeaks);
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  /**
   * Positions the rigid city tiles in logical world space modulo TILE_SIZE_M so BOTH
   * streets and skyscrapers stay 100% locked together with zero relative sliding!
   */
  update(localPos: Vec3, logicalPos: Vec3, dt: number): void {
    if (!this.group.visible) {
      return;
    }
    this.elapsedS += Math.min(0.1, Math.max(0, dt));

    this.group.position.set(localPos.x, localPos.y, localPos.z);

    // Keep the West-side tile indices fixed relative to the current world cell so
    // streets & buildings translate together rigidly in 3D space (100% real parallax!).
    const baseCellX = Math.floor(logicalPos.x / TILE_SIZE_M);
    const baseCellZ = Math.floor(logicalPos.z / TILE_SIZE_M);
    const offsetX = baseCellX * TILE_SIZE_M - logicalPos.x;
    const offsetZ = baseCellZ * TILE_SIZE_M - logicalPos.z;

    for (const tile of this.tiles) {
      tile.group.position.set(
        (tile.gx + 0.5) * TILE_SIZE_M + offsetX,
        -VALLEY_DROP_M,
        (tile.gz + 0.5) * TILE_SIZE_M + offsetZ,
      );
    }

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

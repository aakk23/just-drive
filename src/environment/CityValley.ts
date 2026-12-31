import * as THREE from 'three';
import { createSeededRandom } from '../world/RoadSpline.ts';
import type { Vec3 } from '../world/types.ts';

const TILE_SIZE_M = 340;
// Shift tile origin East edge of worldCellX = -1 to x = -120 m so crossing x = 0 (left/right lane)
// NEVER changes any tile's worldCellX or building heights!
const CITY_GRID_ORIGIN_X = -120;
// Deep enough below the road & trailing switchback legs that the city floor never cuts through cliffs.
const VALLEY_DROP_M = 68;

function createNightCityTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = createSeededRandom(20261226);

  ctx.fillStyle = '#03060d';
  ctx.fillRect(0, 0, size, size);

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

  const step = 128;
  for (let g = 0; g < size; g += step) {
    ctx.fillStyle = 'rgba(255, 200, 118, 0.56)';
    ctx.fillRect(g, 0, 2.8, size);
    ctx.fillRect(0, g, size, 2.8);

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

  for (let g = 64; g < size; g += 128) {
    ctx.fillStyle = 'rgba(255, 174, 92, 0.24)';
    ctx.fillRect(g, 0, 1.4, size);
    ctx.fillRect(0, g, size, 1.4);
  }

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
  gradV.addColorStop(0, 'rgba(255, 162, 74, 0.32)');
  gradV.addColorStop(0.28, 'rgba(210, 128, 78, 0.15)');
  gradV.addColorStop(0.62, 'rgba(54, 78, 126, 0.06)');
  gradV.addColorStop(1, 'rgba(6, 12, 24, 0)');
  ctx.fillStyle = gradV;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Towering jagged mountain peak arc strictly inside the East (+X) hemisphere
 * (`angle ∈ [-0.40π, +0.40π]` -> x >= +173 m everywhere), planted firmly at the
 * valley floor (`-VALLEY_DROP_M - 4`) so peaks NEVER leak or float over the West city!
 */
function buildEastPeakArcGeometry(): THREE.BufferGeometry {
  const segs = 84;
  const radius = 560;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rand = createSeededRandom(900123);

  const colLow = new THREE.Color('#060c16');
  const colHigh = new THREE.Color('#19283e');
  const base = -VALLEY_DROP_M - 38;

  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    const angle = -Math.PI * 0.40 + t * Math.PI * 0.80;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const edgeFade = Math.sin(t * Math.PI);
    const h =
      edgeFade *
      (120 +
        Math.abs(Math.sin(t * 17.3 + 0.8)) * 78 +
        Math.abs(Math.cos(t * 9.1 - 0.5)) * 54 +
        rand() * 20);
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

interface TileBlueprint {
  towerMatrices: THREE.Matrix4[];
  beaconMatrices: THREE.Matrix4[];
}

function buildCityTileBlueprint(): TileBlueprint {
  const rand = createSeededRandom(20260718);
  const towerMatrices: THREE.Matrix4[] = [];
  const beaconMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  const cells = 8;
  const cellSize = TILE_SIZE_M / cells;

  for (let gx = 0; gx < cells; gx += 1) {
    for (let gz = 0; gz < cells; gz += 1) {
      if (rand() < 0.28) {
        continue;
      }
      const count = rand() < 0.45 ? 2 : 1;
      for (let k = 0; k < count; k += 1) {
        const cx = (gx + 0.25 + rand() * 0.5) * cellSize - TILE_SIZE_M * 0.5;
        const cz = (gz + 0.25 + rand() * 0.5) * cellSize - TILE_SIZE_M * 0.5;
        const isHero = rand() < 0.20;
        const w = isHero ? 11 + rand() * 9 : 6 + rand() * 8;
        const d = isHero ? 11 + rand() * 9 : 6 + rand() * 8;
        const h = isHero ? 42 + rand() * 44 : 14 + rand() * 28;

        dummy.position.set(cx, h * 0.5, cz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(w, h, d);
        dummy.updateMatrix();
        towerMatrices.push(dummy.matrix.clone());

        if (isHero) {
          dummy.position.set(cx, h + 1.4, cz);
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

interface CityTileRecord {
  gx: number;
  gz: number;
  group: THREE.Group;
  cityGround: THREE.Mesh;
  rockGround: THREE.Mesh;
  tallTowers: THREE.InstancedMesh;
  tallBeacons: THREE.InstancedMesh;
}

/**
 * World-anchored infinite Night City Valley overlook for Mountain Pass:
 * - Grid origin sits at x = CITY_GRID_ORIGIN_X (-120 m) and each tile picks its
 *   tall vs low-rise mesh strictly by invariant `worldCellX` — so crossing the yellow
 *   center line (left lane <-> right lane) NEVER changes any building's height!
 * - Streets, buildings, and red aviation beacons live inside the exact same rigid tile group.
 * - East alpine peak arc stays strictly inside the East (+X) hemisphere and planted on the ground.
 */
const MOUNTAIN_SLOPE_DY_DX = 0.14;

/**
 * Single continuous dark granite mountainside backing ALL switchback terraces seamlessly
 * along `worldY = worldX * 0.14 - 1.2` (matching RoadSpline's exact identity dy/dx === 0.14!),
 * then plunging straight down into the glowing city floor West of x = -12 m.
 */
function buildContinuousMountainSlopeGeometry(): THREE.BufferGeometry {
  const xDrop = -150;
  const yDrop = -76;
  const xEdge = -11;
  const yEdge = xEdge * MOUNTAIN_SLOPE_DY_DX - 1.2;
  const xMax = 1400;
  const yMax = xMax * MOUNTAIN_SLOPE_DY_DX - 1.2;
  const zHalf = 1900;
  const positions = new Float32Array([
    xDrop, yDrop, -zHalf,
    xEdge, yEdge, -zHalf,
    xMax, yMax, -zHalf,
    xDrop, yDrop, zHalf,
    xEdge, yEdge, zHalf,
    xMax, yMax, zHalf,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex([
    0, 3, 1, 1, 3, 4, // Steep West cliff drop into the glowing city floor
    1, 4, 2, 2, 4, 5, // Continuous East mountainside hugging every switchback road to ~1.2 m!
  ]);
  geo.computeVertexNormals();
  return geo;
}

export class CityValley {
  readonly group = new THREE.Group();

  private readonly cityTex: THREE.CanvasTexture;
  private readonly windowTex: THREE.CanvasTexture;
  private readonly glowTex: THREE.CanvasTexture;
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private readonly glowArc: THREE.Mesh;
  private readonly eastPeaks: THREE.Mesh;
  private readonly mountainSlopeMesh: THREE.Mesh;
  private readonly worldTileLayer = new THREE.Group();
  private readonly tiles: CityTileRecord[] = [];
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
    // Solid dark mountain bedrock under the climbing switchbacks (never city streets under a mountain!).
    const rockGroundMat = new THREE.MeshBasicMaterial({
      color: '#050a13',
      fog: true,
      side: THREE.DoubleSide,
    });

    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    const towerMat = new THREE.MeshBasicMaterial({
      map: this.windowTex,
      color: '#d4e2f8',
      fog: true,
    });

    const beaconGeo = new THREE.SphereGeometry(1.1, 6, 6);
    this.beaconMat = new THREE.MeshBasicMaterial({
      color: '#ff4242',
      fog: false,
    });

    this.ownedGeos.push(planeGeo, towerGeo, beaconGeo);
    this.ownedMats.push(planeMat, rockGroundMat, towerMat, this.beaconMat);

    const tallBp = buildCityTileBlueprint();

    // Rigid 4×6 grid spanning West (-X) across North-West through South-West (~1.36 × 2.04 km).
    // worldCellX <= -1 (x <= -120 m): glowing city streets + skyscrapers + beacons.
    // worldCellX >= 0  (x >= -120 m): solid dark mountain bedrock (NO floating ridge over city streets!).
    for (let gx = -3; gx <= 0; gx += 1) {
      for (let gz = -3; gz <= 2; gz += 1) {
        const tileGroup = new THREE.Group();
        const cityGround = new THREE.Mesh(planeGeo, planeMat);
        const rockGround = new THREE.Mesh(planeGeo, rockGroundMat);
        tileGroup.add(cityGround, rockGround);

        const tallTowers = new THREE.InstancedMesh(towerGeo, towerMat, tallBp.towerMatrices.length);
        tallTowers.frustumCulled = false;
        for (let i = 0; i < tallBp.towerMatrices.length; i += 1) {
          tallTowers.setMatrixAt(i, tallBp.towerMatrices[i]!);
        }
        tallTowers.instanceMatrix.needsUpdate = true;

        const tallBeacons = new THREE.InstancedMesh(
          beaconGeo,
          this.beaconMat,
          tallBp.beaconMatrices.length,
        );
        tallBeacons.frustumCulled = false;
        for (let i = 0; i < tallBp.beaconMatrices.length; i += 1) {
          tallBeacons.setMatrixAt(i, tallBp.beaconMatrices[i]!);
        }
        tallBeacons.instanceMatrix.needsUpdate = true;

        tileGroup.add(tallTowers, tallBeacons);
        this.worldTileLayer.add(tileGroup);
        this.tiles.push({ gx, gz, group: tileGroup, cityGround, rockGround, tallTowers, tallBeacons });
      }
    }

    // Soft warm city horizon light-pollution glow arc strictly over West (-X) hemisphere
    const glowGeo = new THREE.CylinderGeometry(
      620,
      620,
      200,
      48,
      1,
      true,
      Math.PI * 0.08,
      Math.PI * 0.84,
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
    this.glowArc.position.set(0, -28, 0);
    this.glowArc.renderOrder = -1;

    // Towering East alpine peak arc strictly inside the East (+X) mountain hemisphere
    const peakGeo = buildEastPeakArcGeometry();
    const peakMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      fog: true,
    });
    this.ownedGeos.push(peakGeo);
    this.ownedMats.push(peakMat);
    this.eastPeaks = new THREE.Mesh(peakGeo, peakMat);

    // Continuous solid dark mountain slope backing EVERY switchback leg (zero floating strips or voids!)
    const slopeGeo = buildContinuousMountainSlopeGeometry();
    const slopeMat = new THREE.MeshBasicMaterial({
      color: '#070e1a',
      side: THREE.DoubleSide,
      fog: true,
    });
    this.ownedGeos.push(slopeGeo);
    this.ownedMats.push(slopeMat);
    this.mountainSlopeMesh = new THREE.Mesh(slopeGeo, slopeMat);
    this.mountainSlopeMesh.frustumCulled = false;

    this.group.add(this.worldTileLayer, this.mountainSlopeMesh, this.glowArc, this.eastPeaks);
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  /**
   * Locks every city tile & building in invariant logical world space anchored at
   * CITY_GRID_ORIGIN_X (-120 m). Lane changes never toggle tile identities or building heights!
   */
  update(localPos: Vec3, logicalPos: Vec3, dt: number, fogSuppress = 0): void {
    if (!this.group.visible) {
      return;
    }
    this.elapsedS += Math.min(0.1, Math.max(0, dt));

    this.group.position.set(localPos.x, localPos.y, localPos.z);

    // Shift cell boundaries relative to CITY_GRID_ORIGIN_X (-120 m) so x = 0 (road centerline)
    // is NEVER a cell boundary! Every worldCellX <= -1 is permanently tall skyline forever.
    const relX = logicalPos.x - CITY_GRID_ORIGIN_X;
    const baseCellX = Math.floor(relX / TILE_SIZE_M);
    const baseCellZ = Math.floor(logicalPos.z / TILE_SIZE_M);
    const offsetX = baseCellX * TILE_SIZE_M + CITY_GRID_ORIGIN_X - logicalPos.x;
    const offsetZ = baseCellZ * TILE_SIZE_M - logicalPos.z;

    for (const tile of this.tiles) {
      const worldCellX = baseCellX + tile.gx;
      // Glowing city strictly West of x = -120 m (worldCellX <= -1); solid dark bedrock East!
      const isCity = worldCellX <= -1;
      tile.cityGround.visible = isCity;
      tile.rockGround.visible = !isCity;
      tile.tallTowers.visible = isCity;
      tile.tallBeacons.visible = isCity;

      tile.group.position.set(
        (tile.gx + 0.5) * TILE_SIZE_M + offsetX,
        -VALLEY_DROP_M,
        (tile.gz + 0.5) * TILE_SIZE_M + offsetZ,
      );
    }

    // Position the single continuous mountain slope in real world coordinates so EVERY road leg
    // (SEG 0, SEG 2, SEG 4...) sits solidly on top of one continuous mountain face!
    this.mountainSlopeMesh.position.set(
      -logicalPos.x,
      -logicalPos.y,
      0,
    );

    const fogVis = Math.max(0, Math.min(1, 1 - fogSuppress));
    const pulse = (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(this.elapsedS * 2.4))) * fogVis;
    this.beaconMat.color.setRGB(1.0 * pulse, 0.22 * pulse, 0.20 * pulse);
    const glowMat = this.glowArc.material;
    if (glowMat instanceof THREE.MeshBasicMaterial) {
      glowMat.opacity = fogVis;
    }
  }

  dispose(): void {
    this.cityTex.dispose();
    this.windowTex.dispose();
    this.glowTex.dispose();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}

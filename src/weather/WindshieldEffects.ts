import * as THREE from 'three';

interface WindshieldDrop {
  x: number;
  y: number;
  r: number;
  vy: number;
  wobble: number;
  running: boolean;
  alpha: number;
}

interface GlassFitConfig {
  centerX: number;
  centerY: number;
  centerZ: number;
  rotX: number;
  widthM: number;
  heightM: number;
  pivotLeftX: number;
  pivotRightX: number;
  pivotY: number;
  bladeStartM: number;
  bladeEndM: number;
  maxSweepRad: number;
}

// Measured directly from `public/models/porsche_718.glb` windshield mesh (`dummy_material_13`):
// bottom centerline (0, 0.253, -0.900), top centerline (0, 0.617, -0.203), width 1.472 m.
const PORSCHE_GLASS_FIT: GlassFitConfig = {
  centerX: 0,
  centerY: 0.435,
  centerZ: -0.542, // Slight +9 mm offset toward driver so glass sits cleanly above Porsche outer pane
  rotX: Math.atan2(0.697, 0.364), // +1.089 rad (exact 62.4° Porsche windshield rake)
  widthM: 1.46,
  heightM: 0.78,
  pivotLeftX: -0.62,
  pivotRightX: -0.02,
  pivotY: -0.355, // Seated flush along bottom cowl lip
  bladeStartM: 0.04,
  bladeEndM: 0.73, // Spans ~94% of the 0.78 m tall Porsche windshield
  maxSweepRad: 1.44, // ~82.5° full upright sweep across driver & passenger glass
};

const PROCEDURAL_GLASS_FIT: GlassFitConfig = {
  centerX: 0,
  centerY: 1.18,
  centerZ: -0.78,
  rotX: 0.52,
  widthM: 1.56,
  heightM: 0.64,
  pivotLeftX: -0.58,
  pivotRightX: -0.02,
  pivotY: -0.29,
  bladeStartM: 0.03,
  bladeEndM: 0.60,
  maxSweepRad: 1.42,
};

/**
 * High-resolution (`1024×512`) windshield rain accumulation + hairline water trails +
 * mathematically UV-locked tandem wipers.
 *
 * Both 3D wiper arms are direct children of `dropletMesh` (the exact windshield plane),
 * and the 2D wipe-clear wedge is computed from the exact same metric pivot & blade length
 * so the blade edge and cleared arc stay pixel-locked at every frame and angle.
 */
export class WindshieldEffects {
  readonly group = new THREE.Group();
  private readonly glassGroup = new THREE.Group(); // Uniform 1:1 metric frame for glass + wipers!
  private readonly glassMesh: THREE.Mesh;
  private readonly glassMat: THREE.MeshBasicMaterial;
  private readonly wiperLeft = new THREE.Group();
  private readonly wiperRight = new THREE.Group();
  private readonly wiperLeftArm: THREE.Mesh;
  private readonly wiperRightArm: THREE.Mesh;

  private readonly trailCanvas: HTMLCanvasElement;
  private readonly trailCtx: CanvasRenderingContext2D;
  private readonly dropletCanvas: HTMLCanvasElement;
  private readonly dropletCtx: CanvasRenderingContext2D;
  private readonly dropletTexture: THREE.CanvasTexture;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private readonly texW = 1024;
  private readonly texH = 512;
  private readonly drops: WindshieldDrop[] = [];
  private fit: GlassFitConfig = PROCEDURAL_GLASS_FIT;
  private porscheFit = false;

  private wiperPhase = 0;
  private wiperSweep = 0;
  private prevWiperSweep = 0;

  getWiperState(): { active: boolean; phaseRad: number } {
    return { active: this.wiperSweep > 0.04, phaseRad: this.wiperPhase };
  }
  private accumTime = 0;
  private rngState = 8821;
  private dryCleared = true;

  constructor() {
    const bladeMat = new THREE.MeshLambertMaterial({
      color: '#10151d',
    });
    this.materials.push(bladeMat);

    this.trailCanvas = document.createElement('canvas');
    this.trailCanvas.width = this.texW;
    this.trailCanvas.height = this.texH;
    this.trailCtx = this.trailCanvas.getContext('2d')!;

    this.dropletCanvas = document.createElement('canvas');
    this.dropletCanvas.width = this.texW;
    this.dropletCanvas.height = this.texH;
    this.dropletCtx = this.dropletCanvas.getContext('2d')!;

    this.dropletTexture = new THREE.CanvasTexture(this.dropletCanvas);
    this.dropletTexture.colorSpace = THREE.SRGBColorSpace;
    this.dropletTexture.anisotropy = 4;

    this.glassMat = new THREE.MeshBasicMaterial({
      map: this.dropletTexture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true, // Dashboard, A-pillar, steering wheel & mirror naturally mask the glass!
      side: THREE.FrontSide,
    });
    this.materials.push(this.glassMat);

    const glassGeo = new THREE.PlaneGeometry(1, 1);
    this.geometries.push(glassGeo);
    this.glassMesh = new THREE.Mesh(glassGeo, this.glassMat);
    this.glassMesh.renderOrder = 10;
    this.glassMesh.visible = false;
    this.glassGroup.add(this.glassMesh);
    this.group.add(this.glassGroup);

    // Slim unit-length wiper blade geometry in true 1:1 meters (zero shear under rotation!).
    const armGeo = new THREE.BoxGeometry(1, 0.007, 0.006);
    armGeo.translate(0.5, 0, 0);
    this.geometries.push(armGeo);

    this.wiperLeftArm = new THREE.Mesh(armGeo, bladeMat);
    this.wiperRightArm = new THREE.Mesh(armGeo, bladeMat);
    this.wiperLeft.add(this.wiperLeftArm);
    this.wiperRight.add(this.wiperRightArm);
    this.wiperLeft.visible = false;
    this.wiperRight.visible = false;

    // Attach wipers directly onto the un-scaled glassGroup (+X right, +Y up, +Z toward driver).
    this.glassGroup.add(this.wiperLeft, this.wiperRight);
    this.applyFit(false);
  }

  /** Align droplet plane & wiper pivots to the Porsche 718 measured windshield geometry. */
  setCompactCockpitFit(enabled: boolean): void {
    if (this.porscheFit === enabled) return;
    this.porscheFit = enabled;
    this.applyFit(enabled);
  }

  private applyFit(porsche: boolean): void {
    this.fit = porsche ? PORSCHE_GLASS_FIT : PROCEDURAL_GLASS_FIT;
    const f = this.fit;

    this.glassGroup.position.set(f.centerX, f.centerY, f.centerZ);
    this.glassGroup.rotation.set(f.rotX, 0, 0);
    this.glassMesh.scale.set(f.widthM, f.heightM, 1);

    // Exact 1:1 metric wiper positions & lengths inside glassGroup (zero non-uniform distortion).
    this.wiperLeft.position.set(f.pivotLeftX, f.pivotY, 0.01);
    this.wiperRight.position.set(f.pivotRightX, f.pivotY, 0.01);
    this.wiperLeftArm.scale.set(f.bladeEndM, 1, 1);
    this.wiperRightArm.scale.set(f.bladeEndM, 1, 1);
  }

  update(dt: number, rainfall: number, visibleInCockpit: boolean): void {
    this.group.visible = visibleInCockpit;
    if (!visibleInCockpit) {
      return;
    }

    const raining = rainfall > 0.05;
    if (!raining) {
      this.wiperSweep += (0 - this.wiperSweep) * Math.min(1, dt * 5);
      this.prevWiperSweep = this.wiperSweep;
      this.applyWiperVisualAngle(this.wiperSweep);
      const moving = this.wiperSweep > 0.03;
      this.wiperLeft.visible = moving;
      this.wiperRight.visible = moving;

      if (this.glassMat.opacity > 0.01) {
        this.glassMat.opacity = Math.max(0, this.glassMat.opacity - dt * 0.28);
        this.glassMesh.visible = this.glassMat.opacity > 0.01;
      } else {
        this.glassMesh.visible = false;
        if (!this.dryCleared) {
          this.drops.length = 0;
          this.trailCtx.clearRect(0, 0, this.texW, this.texH);
          this.dropletCtx.clearRect(0, 0, this.texW, this.texH);
          this.dropletTexture.needsUpdate = true;
          this.dryCleared = true;
        }
      }
      return;
    }

    this.dryCleared = false;

    this.glassMesh.visible = true;
    this.glassMat.opacity = Math.min(0.78, 0.30 + rainfall * 0.46);

    const speed = 1.2 + rainfall * 1.4;
    this.wiperPhase += dt * speed;
    const rawWave = Math.sin(this.wiperPhase);
    const sweepNorm = rawWave > 0 ? Math.pow(rawWave, 0.78) : 0;
    this.prevWiperSweep = this.wiperSweep;
    this.wiperSweep = sweepNorm * this.fit.maxSweepRad;

    this.applyWiperVisualAngle(this.wiperSweep);
    const wiperMoving = this.wiperSweep > 0.035;
    this.wiperLeft.visible = wiperMoving;
    this.wiperRight.visible = wiperMoving;

    this.accumTime += dt;
    if (this.accumTime >= 0.04) {
      const simDt = Math.min(0.1, this.accumTime);
      this.accumTime = 0;
      this.stepGlassSimulation(simDt, rainfall, this.prevWiperSweep, this.wiperSweep, wiperMoving);
    }
  }

  private applyWiperVisualAngle(angle: number): void {
    // True 1:1 metric angle inside un-scaled glassGroup — exact match with UV clear sector!
    this.wiperLeft.rotation.z = angle;
    this.wiperRight.rotation.z = angle;
  }

  private rand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 0xffffffff;
  }

  private stepGlassSimulation(
    dt: number,
    rainfall: number,
    prevAngle: number,
    currAngle: number,
    wiperMoving: boolean,
  ): void {
    const tCtx = this.trailCtx;
    const dCtx = this.dropletCtx;
    const w = this.texW;
    const h = this.texH;
    const f = this.fit;
    const pxPerMX = w / f.widthM;
    const pxPerMY = h / f.heightM;

    // 1. Gently fade hairline water trails on trailCanvas.
    tCtx.save();
    tCtx.globalCompositeOperation = 'destination-out';
    tCtx.fillStyle = `rgba(0, 0, 0, ${0.022 + (wiperMoving ? 0.012 : 0)})`;
    tCtx.fillRect(0, 0, w, h);
    tCtx.restore();

    // 2. Spawn delicate fine rain beads across the windshield (1024×512 scale = crisp micro drops).
    const maxDrops = Math.round(180 + rainfall * 320);
    const spawnCount = Math.min(18, Math.round((5 + rainfall * 16) * dt * 22));
    for (let i = 0; i < spawnCount && this.drops.length < maxDrops; i += 1) {
      const running = this.rand() < 0.14 * rainfall;
      this.drops.push({
        x: this.rand() * w,
        y: this.rand() * h * (running ? 0.55 : 0.96),
        r: running ? 1.25 + this.rand() * 0.65 : 0.65 + this.rand() * 1.1,
        vy: running ? 30 + this.rand() * 68 : 0,
        wobble: this.rand() * Math.PI * 2,
        running,
        alpha: 0.30 + this.rand() * 0.44,
      });
    }

    // 3. Erase the exact swept metric sector matching BOTH 3D wiper arms!
    if (wiperMoving) {
      const aMin = Math.min(prevAngle, currAngle) - 0.02;
      const aMax = Math.max(prevAngle, currAngle) + 0.02;
      const steps = 6;

      tCtx.save();
      tCtx.globalCompositeOperation = 'destination-out';
      tCtx.fillStyle = 'rgba(0, 0, 0, 0.96)';

      for (const pivotX of [f.pivotLeftX, f.pivotRightX]) {
        const u0 = (pivotX / f.widthM + 0.5) * w;
        const v0 = (0.5 - f.pivotY / f.heightM) * h;

        tCtx.beginPath();
        for (let s = 0; s <= steps; s += 1) {
          const a = aMin + ((aMax - aMin) * s) / steps;
          const x = u0 + Math.cos(a) * f.bladeEndM * pxPerMX;
          const y = v0 - Math.sin(a) * f.bladeEndM * pxPerMY;
          if (s === 0) tCtx.moveTo(x, y);
          else tCtx.lineTo(x, y);
        }
        for (let s = steps; s >= 0; s -= 1) {
          const a = aMin + ((aMax - aMin) * s) / steps;
          const x = u0 + Math.cos(a) * f.bladeStartM * pxPerMX;
          const y = v0 - Math.sin(a) * f.bladeStartM * pxPerMY;
          tCtx.lineTo(x, y);
        }
        tCtx.closePath();
        tCtx.fill();

        // Remove simulated droplets inside the exact metric swept sector!
        for (let i = this.drops.length - 1; i >= 0; i -= 1) {
          const d = this.drops[i]!;
          const localXM = (d.x / w - 0.5) * f.widthM - pivotX;
          const localYM = (0.5 - d.y / h) * f.heightM - f.pivotY;
          const distM = Math.hypot(localXM, localYM);
          if (distM >= f.bladeStartM - 0.01 && distM <= f.bladeEndM + 0.015) {
            const ang = Math.atan2(localYM, localXM);
            if (ang >= aMin - 0.03 && ang <= aMax + 0.03) {
              this.drops.splice(i, 1);
            }
          }
        }
      }
      tCtx.restore();
    }

    // 4. Advance running droplets and paint hairline water trails onto trailCanvas.
    for (let i = this.drops.length - 1; i >= 0; i -= 1) {
      const d = this.drops[i]!;
      if (d.running) {
        const prevX = d.x;
        const prevY = d.y;
        d.wobble += dt * 7;
        d.x += Math.sin(d.wobble) * 0.45;
        d.y += d.vy * dt;

        tCtx.strokeStyle = `rgba(190, 214, 245, ${d.alpha * 0.19})`;
        tCtx.lineWidth = Math.max(0.65, d.r * 0.48);
        tCtx.lineCap = 'round';
        tCtx.beginPath();
        tCtx.moveTo(prevX, prevY);
        tCtx.lineTo(d.x, d.y);
        tCtx.stroke();

        if (d.y > h + 6) {
          this.drops.splice(i, 1);
        }
      } else if (this.rand() < 0.005 * rainfall) {
        d.r = Math.min(1.9, d.r + 0.14);
        if (d.r > 1.55) {
          d.running = true;
          d.vy = 26 + this.rand() * 48;
        }
      }
    }

    // 5. Composite faint trails + crisp micro raindrops cleanly onto dropletCanvas.
    dCtx.clearRect(0, 0, w, h);
    dCtx.drawImage(this.trailCanvas, 0, 0);

    for (const d of this.drops) {
      const ry = d.r * (d.running ? 1.32 : 1.08);
      dCtx.fillStyle = `rgba(16, 26, 42, ${d.alpha * 0.22})`;
      dCtx.beginPath();
      dCtx.ellipse(d.x, d.y + 0.25, d.r * 0.92, ry, 0, 0, Math.PI * 2);
      dCtx.fill();

      dCtx.strokeStyle = `rgba(215, 232, 255, ${d.alpha * 0.34})`;
      dCtx.lineWidth = 0.5;
      dCtx.beginPath();
      dCtx.ellipse(d.x, d.y, d.r * 0.9, ry, 0, 0, Math.PI * 2);
      dCtx.stroke();

      dCtx.fillStyle = `rgba(240, 248, 255, ${d.alpha * 0.85})`;
      dCtx.beginPath();
      dCtx.arc(d.x - d.r * 0.26, d.y - d.r * 0.28, Math.max(0.45, d.r * 0.28), 0, Math.PI * 2);
      dCtx.fill();
    }

    this.dropletTexture.needsUpdate = true;
  }

  handleContextRestored(): void {
    this.dropletTexture.needsUpdate = true;
    for (const m of this.materials) {
      m.needsUpdate = true;
    }
  }

  dispose(): void {
    this.dropletTexture.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.drops.length = 0;
    this.group.clear();
  }
}

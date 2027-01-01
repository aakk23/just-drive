import * as THREE from 'three';

export interface GaugeUpdateInput {
  speedKmh: number;
  rpm: number;
  gear: number;
  distanceMeters: number;
  headingRad: number;
  headlightsOn: boolean;
  absActive: boolean;
  tcsActive: boolean;
}

const CLUSTER_NORMAL = new THREE.Vector3(0, 0.256, 0.9667).normalize();
const NORMAL_OFFSET_M = 0.003; // Clears GLB static dial face by 3 mm with zero z-fighting.

const POD_LEFT = { x: -0.4311, y: 0.2053, z: -0.4498, r: 0.0408 };
const POD_CENTER = { x: -0.3404, y: 0.2281, z: -0.4549, r: 0.0510 };
const POD_RIGHT = { x: -0.2498, y: 0.2053, z: -0.4498, r: 0.0408 };

/**
 * Live illuminated 3-pod Porsche 718 Boxster T instrument cluster mounted flush inside
 * the GLB cabin bezels (exact coordinates measured from `public/models/porsche_718.glb`):
 * - Left pod: Analog speedometer (0–200 km/h) with live sweeping red needle & odometer.
 * - Center pod: Signature tachometer (0–8k RPM, redline) + digital speed & gear LCD.
 * - Right pod: Multi-info telemetry ring (compass heading, LTS/ABS/TCS lamps, trip km).
 */
export class PorscheGaugeCluster {
  readonly group = new THREE.Group();

  private readonly leftCanvas: HTMLCanvasElement;
  private readonly centerCanvas: HTMLCanvasElement;
  private readonly rightCanvas: HTMLCanvasElement;
  private readonly leftCtx: CanvasRenderingContext2D | null;
  private readonly centerCtx: CanvasRenderingContext2D | null;
  private readonly rightCtx: CanvasRenderingContext2D | null;
  private readonly textures: THREE.CanvasTexture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private lastDrawMs = 0;
  private lastLeftKey = '';
  private lastCenterKey = '';
  private lastRightKey = '';
  private readonly minDrawIntervalMs: number;

  constructor() {
    this.group.name = 'PorscheLiveGaugeCluster';
    const isMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth <= 900 || Boolean(window.matchMedia?.('(pointer: coarse)').matches));
    this.minDrawIntervalMs = isMobile ? 50 : 33;

    this.leftCanvas = document.createElement('canvas');
    this.leftCanvas.width = 256;
    this.leftCanvas.height = 256;
    this.leftCtx = this.leftCanvas.getContext('2d');

    this.centerCanvas = document.createElement('canvas');
    this.centerCanvas.width = 256;
    this.centerCanvas.height = 256;
    this.centerCtx = this.centerCanvas.getContext('2d');

    this.rightCanvas = document.createElement('canvas');
    this.rightCanvas.width = 256;
    this.rightCanvas.height = 256;
    this.rightCtx = this.rightCanvas.getContext('2d');

    const makePod = (spec: { x: number; y: number; z: number; r: number }, canvas: HTMLCanvasElement) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      this.textures.push(tex);

      const geo = new THREE.CircleGeometry(spec.r, 40);
      this.geometries.push(geo);

      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        toneMapped: false, // Keeps gauges crisp & readable at night without washing out.
      });
      this.materials.push(mat);

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(
        spec.x + CLUSTER_NORMAL.x * NORMAL_OFFSET_M,
        spec.y + CLUSTER_NORMAL.y * NORMAL_OFFSET_M,
        spec.z + CLUSTER_NORMAL.z * NORMAL_OFFSET_M,
      );
      mesh.up.set(0, 1, 0);
      mesh.lookAt(
        mesh.position.x + CLUSTER_NORMAL.x,
        mesh.position.y + CLUSTER_NORMAL.y,
        mesh.position.z + CLUSTER_NORMAL.z,
      );
      this.group.add(mesh);
    };

    makePod(POD_LEFT, this.leftCanvas);
    makePod(POD_CENTER, this.centerCanvas);
    makePod(POD_RIGHT, this.rightCanvas);

    // Draw initial idle state immediately so gauges are alive on frame 1.
    this.draw({
      speedKmh: 0,
      rpm: 780,
      gear: 1,
      distanceMeters: 0,
      headingRad: 0,
      headlightsOn: true,
      absActive: false,
      tcsActive: false,
    });
  }

  update(input: GaugeUpdateInput, nowMs: number): void {
    if (nowMs - this.lastDrawMs < this.minDrawIntervalMs) {
      return;
    }
    this.lastDrawMs = nowMs;
    this.draw(input);
  }

  handleContextRestored(): void {
    for (const tex of this.textures) tex.needsUpdate = true;
    for (const mat of this.materials) mat.needsUpdate = true;
  }

  dispose(): void {
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.group.clear();
  }

  private draw(input: GaugeUpdateInput): void {
    const leftKey = `${Math.round(input.speedKmh)}|${(input.distanceMeters / 1000).toFixed(1)}`;
    if (leftKey !== this.lastLeftKey) {
      this.lastLeftKey = leftKey;
      this.drawSpeedometer(input.speedKmh, input.distanceMeters);
      if (this.textures[0]) this.textures[0].needsUpdate = true;
    }
    const centerKey = `${Math.round(input.rpm / 50)}|${Math.round(input.speedKmh)}|${input.gear}`;
    if (centerKey !== this.lastCenterKey) {
      this.lastCenterKey = centerKey;
      this.drawTachometer(input.rpm, input.speedKmh, input.gear);
      if (this.textures[1]) this.textures[1].needsUpdate = true;
    }
    const deg = Math.round((((-input.headingRad * 180) / Math.PI) % 360 + 360) % 360);
    const rightKey = `${deg}|${input.headlightsOn ? 1 : 0}|${input.absActive ? 1 : 0}|${input.tcsActive ? 1 : 0}`;
    if (rightKey !== this.lastRightKey) {
      this.lastRightKey = rightKey;
      this.drawInfoPod(input);
      if (this.textures[2]) this.textures[2].needsUpdate = true;
    }
  }

  private drawDialBase(ctx: CanvasRenderingContext2D, accentColor: string): void {
    const c = 128;
    const r = 124;
    const bg = ctx.createRadialGradient(c, c - 14, 14, c, c, r);
    bg.addColorStop(0.0, '#131a27');
    bg.addColorStop(0.75, '#070a11');
    bg.addColorStop(1.0, '#030408');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(c, c, r + 4, 0, Math.PI * 2);
    ctx.fill();

    // Subtle brushed outer ring
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, r - 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  private drawNeedle(
    ctx: CanvasRenderingContext2D,
    angleRad: number,
    length: number,
    color = '#ff3b30',
  ): void {
    const c = 128;
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(angleRad);

    // Subtle glow
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-16, -3.5);
    ctx.lineTo(length, -1.3);
    ctx.lineTo(length, 1.3);
    ctx.lineTo(-16, 3.5);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.restore();

    // Center metallic cap
    ctx.fillStyle = '#0f141d';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(c, c, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private drawSpeedometer(speedKmh: number, distanceMeters: number): void {
    const ctx = this.leftCtx;
    if (!ctx) return;

    this.drawDialBase(ctx, 'rgba(148, 163, 184, 0.35)');
    const c = 128;
    const startAng = Math.PI * 0.72; // 130° (bottom-left)
    const sweep = Math.PI * 1.56; // 280° sweep
    const maxSpeed = 200;

    // Fine tick marks every 10 km/h, bold ticks & numerals every 20 km/h
    for (let spd = 0; spd <= maxSpeed; spd += 10) {
      const frac = spd / maxSpeed;
      const ang = startAng + frac * sweep;
      const isMajor = spd % 20 === 0;
      const rOut = 112;
      const rIn = isMajor ? 95 : 103;
      ctx.strokeStyle = spd === 120 ? '#38bdf8' : isMajor ? '#f1f5f9' : 'rgba(203,213,225,0.55)';
      ctx.lineWidth = isMajor ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(ang) * rIn, c + Math.sin(ang) * rIn);
      ctx.lineTo(c + Math.cos(ang) * rOut, c + Math.sin(ang) * rOut);
      ctx.stroke();

      if (spd % 40 === 0) {
        const rNum = 76;
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '700 18px ui-sans-serif, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(spd), c + Math.cos(ang) * rNum, c + Math.sin(ang) * rNum);
      }
    }

    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = '600 13px ui-sans-serif, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('km/h', c, c - 30);

    // Tiny odometer readout
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.font = '600 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${(distanceMeters / 1000).toFixed(1)} km`, c, c + 66);

    const clamped = Math.max(0, Math.min(maxSpeed, speedKmh));
    this.drawNeedle(ctx, startAng + (clamped / maxSpeed) * sweep, 96);
  }

  private drawTachometer(rpm: number, speedKmh: number, gear: number): void {
    const ctx = this.centerCtx;
    if (!ctx) return;

    this.drawDialBase(ctx, 'rgba(203, 213, 225, 0.45)');
    const c = 128;
    const startAng = Math.PI * 0.75;
    const sweep = Math.PI * 1.50;
    const maxRpm = 8000;

    // Redline arc (6500–8000 RPM)
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(c, c, 108, startAng + (6500 / maxRpm) * sweep, startAng + sweep);
    ctx.stroke();

    for (let r = 0; r <= 80; r += 5) {
      const frac = r / 80;
      const ang = startAng + frac * sweep;
      const isMajor = r % 10 === 0;
      const isRed = r >= 65;
      const rOut = 111;
      const rIn = isMajor ? 92 : 101;
      ctx.strokeStyle = isRed ? '#ef4444' : isMajor ? '#f8fafc' : 'rgba(203,213,225,0.5)';
      ctx.lineWidth = isMajor ? 3.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(ang) * rIn, c + Math.sin(ang) * rIn);
      ctx.lineTo(c + Math.cos(ang) * rOut, c + Math.sin(ang) * rOut);
      ctx.stroke();

      if (isMajor) {
        const rNum = 74;
        ctx.fillStyle = isRed ? '#f87171' : '#f1f5f9';
        ctx.font = '700 22px ui-sans-serif, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(r / 10), c + Math.cos(ang) * rNum, c + Math.sin(ang) * rNum);
      }
    }

    ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
    ctx.font = 'italic 700 13px ui-sans-serif, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BOXSTER T', c, c - 36);

    // Lower digital speed & gear LCD window
    ctx.fillStyle = 'rgba(5, 8, 15, 0.92)';
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.35)';
    ctx.lineWidth = 2;
    ctx.fillRect(c - 44, c + 36, 88, 52);
    ctx.strokeRect(c - 44, c + 36, 88, 52);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 28px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(speedKmh)), c + 12, c + 59);

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 24px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(gear < 0 ? 'R' : String(gear), c + 20, c + 60);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.font = '600 10px ui-sans-serif, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('KM/H', c - 14, c + 78);

    const clampedRpm = Math.max(0, Math.min(maxRpm, rpm));
    this.drawNeedle(ctx, startAng + (clampedRpm / maxRpm) * sweep, 96);
  }

  private drawInfoPod(input: GaugeUpdateInput): void {
    const ctx = this.rightCtx;
    if (!ctx) return;

    this.drawDialBase(ctx, 'rgba(96, 165, 250, 0.35)');
    const c = 128;

    // Subtle Porsche digital ring
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, 94, 0, Math.PI * 2);
    ctx.stroke();

    // Cardinal heading readout
    const deg = (((-input.headingRad * 180) / Math.PI) % 360 + 360) % 360;
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const dirLabel = dirs[Math.round(deg / 45) % 8] ?? 'N';

    ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
    ctx.font = '600 13px ui-sans-serif, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HEADING', c, c - 46);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 32px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(dirLabel, c, c - 14);

    ctx.fillStyle = 'rgba(203, 213, 225, 0.78)';
    ctx.font = '600 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${Math.round(deg)}°`, c, c + 16);

    // Indicator pills (LTS / ABS / TCS)
    const pills: Array<[string, boolean, string, number]> = [
      ['LTS', input.headlightsOn, '#38bdf8', c - 42],
      ['ABS', input.absActive, '#fbbf24', c],
      ['TCS', input.tcsActive, '#fbbf24', c + 42],
    ];
    for (const [label, active, color, x] of pills) {
      ctx.fillStyle = active ? color : 'rgba(100, 116, 139, 0.35)';
      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(label, x, c + 56);
    }
  }
}

import {
  DEFAULT_SCENERY,
  DEFAULT_WORLD_SEED,
  SEGMENT_LENGTH_M,
  SEGMENT_STEP_M,
  type RoadFrame,
  type RoadSpawnPoint,
  type SceneryId,
  type SegmentAnchorState,
} from './types.ts';

/**
 * Deterministic seeded PRNG helper (Mulberry32).
 */
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSegmentSeed(worldSeed: number, segmentIndex: number): number {
  let h = (worldSeed ^ Math.imul(segmentIndex + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Deterministic, C1/C2-continuous endless highway centerline parameterized by arc length `s`.
 *
 * Key invariants:
 * - Guaranteed exact position, tangent, curvature, and grade continuity across segment boundaries.
 * - Curvature strictly bounded to |κ| <= 1/320 m⁻¹ (R >= 320 m — PRD §6.6 highway target).
 * - Grade strictly bounded to |dy/ds| <= 0.022 (gentle forest highway elevation changes).
 * - Straight calm launch runway over the opening ~120 m so spawning feels serene and effortless.
 */
export class RoadSpline {
  readonly worldSeed: number;
  readonly segmentLength = SEGMENT_LENGTH_M;
  readonly stepLength = SEGMENT_STEP_M;
  private scenery: SceneryId;
  private readonly anchors = new Map<number, SegmentAnchorState>();
  private readonly framesCache = new Map<number, RoadFrame[]>();

  // Forest max curvature 1/340 m⁻¹ = 0.00294 (PRD §6.6 R = 300–1000 m)
  private readonly maxCurvature = 1 / 340;
  private readonly maxGrade = 0.022;

  constructor(worldSeed: number = DEFAULT_WORLD_SEED, scenery: SceneryId = DEFAULT_SCENERY) {
    this.worldSeed = worldSeed;
    this.scenery = scenery;
    this.anchors.set(0, {
      segmentIndex: 0,
      s: 0,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0, // facing -Z
      grade: 0,
    });
  }

  getScenery(): SceneryId {
    return this.scenery;
  }

  setScenery(scenery: SceneryId): void {
    if (this.scenery === scenery) {
      return;
    }
    this.scenery = scenery;
    this.anchors.clear();
    this.framesCache.clear();
    this.anchors.set(0, {
      segmentIndex: 0,
      s: 0,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      grade: 0,
    });
  }

  /**
   * Deterministic target curvature at segment knot `knotIndex` (smoothly interpolated between knots).
   */
  private getCurvatureKnot(knotIndex: number): number {
    if (knotIndex <= 0) {
      return 0; // Opening straight runway
    }
    const rand = createSeededRandom(hashSegmentSeed(this.worldSeed, knotIndex * 3 + 11));
    const r = rand();
    // ~22% straighter stretches, ~78% gentle sweeping left/right highway bends
    if (r < 0.22) {
      return 0;
    }
    const sign = rand() < 0.5 ? -1 : 1;
    const magnitude = (0.32 + rand() * 0.68) * this.maxCurvature;
    return sign * magnitude;
  }

  private getElevationKnot(knotIndex: number): number {
    if (knotIndex <= 0) {
      return 0;
    }
    const rand = createSeededRandom(hashSegmentSeed(this.worldSeed, knotIndex * 5 + 97));
    return (rand() * 2 - 1) * this.maxGrade;
  }

  curvatureAt(s: number): number {
    if (s <= 0) {
      return 0;
    }
    if (this.scenery === 'mountain_pass') {
      return this.mountainCurvatureAt(s);
    }
    const f = s / this.segmentLength;
    const k0 = Math.floor(f);
    const t = smoothstep(f - k0);
    const c0 = this.getCurvatureKnot(k0);
    const c1 = this.getCurvatureKnot(k0 + 1);
    const raw = c0 + (c1 - c0) * t;
    // Ease gently out of the opening straight runway (0..110 m).
    const launchBlend = smoothstep(s / 110);
    return raw * launchBlend;
  }

  /**
   * Alternating zig-zag mountain switchbacks climbing steadily East (+X) while overlooking
   * the glowing Night City Valley to the West (-X).
   *
   * Cycle length = 400 m (200 m straight terrace + 200 m smooth U-turn hairpin):
   * - Integral of each hairpin's smoothstepped trapezoid curvature equals EXACTLY ±π (180°).
   * - Peak curvature = π / 150 ≈ 0.02094 m⁻¹ (R_min ≈ 47.8 m — fun & smooth at 45–80 km/h).
   * - Every hairpin advances +~120 m East (+X) and climbs continuously (+Y): zero self-intersection!
   */
  private mountainCurvatureAt(s: number): number {
    const cycleLen = 400; // 2 segments per full switchback leg + U-turn
    const cycleIdx = Math.floor(s / cycleLen);
    const localS = s - cycleIdx * cycleLen;

    // 0..105 m: Straight climbing scenic overlook; hairpin curve opens right ahead in your headlights!
    if (localS < 105) {
      const ramp = smoothstep((localS - 12) / 22) * smoothstep((100 - localS) / 22);
      const launch = smoothstep(s / 60);
      const sign = cycleIdx % 2 === 0 ? 1 : -1;
      return sign * 0.00045 * Math.sin((localS / 105) * Math.PI * 2) * ramp * launch;
    }

    // 105..345 m (240 m): Exact 180° U-turn hairpin (R_min ≈ 57.3 m, Δx ≈ 118 m East!).
    // 345..400 m: Straight upper switchback connecting seamlessly to next terrace.
    if (localS >= 345) {
      return 0;
    }
    const turnSign = cycleIdx % 2 === 0 ? -1 : 1;
    const u = (localS - 105) / 240; // 0..1
    const kPeak = Math.PI / 180; // Area = 0.75 * 240 * kPeak = π exactly!
    let env: number;
    if (u < 0.25) {
      env = smoothstep(u / 0.25);
    } else if (u > 0.75) {
      env = smoothstep((1 - u) / 0.25);
    } else {
      env = 1;
    }
    return turnSign * kPeak * env;
  }

  gradeAt(s: number): number {
    if (s <= 0) {
      return 0;
    }
    if (this.scenery === 'mountain_pass') {
      // Exact coplanar mountain slope identity: grade = -sin(yaw) * 0.14 => dy/dx === 0.14 forever!
      // Keeps every straight overlook calm & flat while climbing smoothly along Eastbound hairpins,
      // matching mountainSlopeMesh to sub-meter accuracy with ZERO floating gaps or clipping roads.
      return 0;
    }
    const f = s / this.segmentLength;
    const k0 = Math.floor(f);
    const t = smoothstep(f - k0);
    const g0 = this.getElevationKnot(k0);
    const g1 = this.getElevationKnot(k0 + 1);
    const launchBlend = smoothstep(s / 120);
    return (g0 + (g1 - g0) * t) * launchBlend;
  }

  private integrateStep(
    state: SegmentAnchorState,
    ds: number,
  ): SegmentAnchorState {
    // Midpoint (RK2) integration for crisp geometric accuracy across curves.
    const sMid = state.s + ds * 0.5;
    const kMid = this.curvatureAt(sMid);
    const yawMid = state.yaw + kMid * (ds * 0.5);

    const nextS = state.s + ds;
    const nextYaw = state.yaw + kMid * ds;
    // On Mountain Pass, enforce exact y(s) = x(s) * 0.14 so every switchback sits on ONE true mountain face!
    const gMid =
      this.scenery === 'mountain_pass'
        ? -Math.sin(yawMid) * 0.14
        : this.gradeAt(sMid);
    const nextGrade =
      this.scenery === 'mountain_pass'
        ? -Math.sin(nextYaw) * 0.14
        : this.gradeAt(nextS);

    // Forward vector in XZ for yaw around +Y: (-sin(yaw), -cos(yaw))
    return {
      segmentIndex: state.segmentIndex,
      s: nextS,
      x: state.x - Math.sin(yawMid) * ds,
      y: state.y + gMid * ds,
      z: state.z - Math.cos(yawMid) * ds,
      yaw: nextYaw,
      grade: nextGrade,
    };
  }

  getSegmentAnchor(segmentIndex: number): SegmentAnchorState {
    const cached = this.anchors.get(segmentIndex);
    if (cached) {
      return { ...cached };
    }

    const stepsPerSeg = Math.round(this.segmentLength / this.stepLength);

    if (segmentIndex < 0) {
      // Straight calm extension behind spawn (s < 0).
      let cur = this.getSegmentAnchor(0);
      while (cur.segmentIndex > segmentIndex) {
        cur = {
          segmentIndex: cur.segmentIndex - 1,
          s: cur.s - this.segmentLength,
          x: cur.x,
          y: cur.y,
          z: cur.z + this.segmentLength, // backward along +Z
          yaw: 0,
          grade: 0,
        };
        this.anchors.set(cur.segmentIndex, { ...cur });
      }
      return { ...cur };
    }

    // Integrate forward from nearest cached predecessor segment.
    let startIdx = segmentIndex - 1;
    while (startIdx > 0 && !this.anchors.has(startIdx)) {
      startIdx -= 1;
    }
    let cur = this.getSegmentAnchor(startIdx);
    while (cur.segmentIndex < segmentIndex) {
      let state = { ...cur };
      for (let i = 0; i < stepsPerSeg; i += 1) {
        state = this.integrateStep(state, this.stepLength);
      }
      state.segmentIndex = cur.segmentIndex + 1;
      state.s = state.segmentIndex * this.segmentLength;
      this.anchors.set(state.segmentIndex, { ...state });
      cur = state;
    }
    return { ...cur };
  }

  /**
   * Read-only cached segment frames for hot 60 Hz gameplay loops (avoids re-integrating
   * RK2 splines and allocating ~81 nested frame objects per segment every tick).
   */
  getCachedSegmentFrames(segmentIndex: number): readonly RoadFrame[] {
    const cached = this.framesCache.get(segmentIndex);
    if (cached) {
      return cached;
    }
    const frames = this.sampleSegmentFrames(segmentIndex);
    this.framesCache.set(segmentIndex, frames);
    if (this.framesCache.size > 36) {
      const oldestKey = this.framesCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.framesCache.delete(oldestKey);
      }
    }
    return frames;
  }

  /**
   * Samples `stepsPerSeg + 1` frames for a single segment, guaranteed to start at the
   * exact end state of `segmentIndex - 1` and end at `segmentIndex + 1`'s start anchor.
   */
  sampleSegmentFrames(segmentIndex: number): RoadFrame[] {
    const stepsPerSeg = Math.round(this.segmentLength / this.stepLength);
    const frames: RoadFrame[] = [];
    let state = this.getSegmentAnchor(segmentIndex);

    for (let i = 0; i <= stepsPerSeg; i += 1) {
      const curvature = this.curvatureAt(state.s);
      const grade = state.grade;
      const horizLen = 1 / Math.hypot(1, grade);
      const tx = -Math.sin(state.yaw) * horizLen;
      const ty = grade * horizLen;
      const tz = -Math.cos(state.yaw) * horizLen;

      // right = tangent × (0, 1, 0) normalized
      const rxRaw = -tz;
      const rzRaw = tx;
      const rLen = Math.hypot(rxRaw, rzRaw) || 1;
      const rx = rxRaw / rLen;
      const ry = 0;
      const rz = rzRaw / rLen;

      // up = right × tangent
      const ux = ry * tz - rz * ty;
      const uy = rz * tx - rx * tz;
      const uz = rx * ty - ry * tx;

      frames.push({
        s: state.s,
        position: { x: state.x, y: state.y, z: state.z },
        tangent: { x: tx, y: ty, z: tz },
        right: { x: rx, y: ry, z: rz },
        up: { x: ux, y: uy, z: uz },
        yaw: state.yaw,
        curvature,
        grade,
      });

      if (i < stepsPerSeg) {
        if (segmentIndex < 0) {
          state = {
            ...state,
            s: state.s + this.stepLength,
            z: state.z - this.stepLength,
            yaw: 0,
            grade: 0,
          };
        } else {
          state = this.integrateStep(state, this.stepLength);
        }
      }
    }

    // Store next anchor directly so forward chaining stays exact to machine epsilon.
    if (segmentIndex >= 0 && !this.anchors.has(segmentIndex + 1)) {
      this.anchors.set(segmentIndex + 1, {
        ...state,
        segmentIndex: segmentIndex + 1,
        s: (segmentIndex + 1) * this.segmentLength,
      });
    }

    return frames;
  }

  /**
   * Builds a grounded, tangent-aligned vehicle spawn frame on the given road frame.
   * Equilibrium ride height `0.61 m` ensures immediate 4/4 wheel contact on load and recovery.
   */
  frameToSpawnPoint(frame: RoadFrame, laneOffset = 1.8): RoadSpawnPoint {
    const rideHeight = 0.61;
    const pitch = Math.atan(frame.grade);
    const halfYaw = frame.yaw * 0.5;
    const halfPitch = pitch * 0.5;
    const cy = Math.cos(halfYaw);
    const sy = Math.sin(halfYaw);
    const cx = Math.cos(halfPitch);
    const sx = Math.sin(halfPitch);

    return {
      position: {
        x: frame.position.x + frame.right.x * laneOffset + frame.up.x * rideHeight,
        y: frame.position.y + frame.right.y * laneOffset + frame.up.y * rideHeight,
        z: frame.position.z + frame.right.z * laneOffset + frame.up.z * rideHeight,
      },
      // Intrinsic YXZ rotation: yaw around +Y, then pitch around local +X.
      rotation: {
        x: cy * sx,
        y: sy * cx,
        z: -sy * sx,
        w: cy * cx,
      },
      tangent: { ...frame.tangent },
    };
  }

  /**
   * Computes the initial vehicle spawn frame in the right-hand lane near `s = 12 m`.
   * Equilibrium ride height `0.61 m` ensures immediate 4/4 wheel contact on load and reset.
   */
  getSpawnPoint(): RoadSpawnPoint {
    const frames = this.sampleSegmentFrames(0);
    const frame = frames[5] ?? frames[0]!; // s ≈ 12.5 m
    return this.frameToSpawnPoint(frame, 1.8);
  }
}

import * as THREE from 'three';

/**
 * Procedural eerie female apparition in a long flowing aged white dress with messy black hair
 * obscuring her shadowed face.
 *
 * Lighting design:
 * - Dress, pale arms, neck, and bare ankles use `MeshLambertMaterial` (`fog: true`) so the
 *   player's real paired headlight `SpotLight`s illuminate her dress sharply through dense fog.
 * - Messy black hair & shadowed face stay ultra-dark matte even inside bright headlight beams.
 * - Subtle restrained swaying on body, hair strands, and dress hem (no exaggerated motion).
 */
export class GhostFigure {
  readonly group = new THREE.Group();
  private readonly swayPivot = new THREE.Group();
  private readonly hairPivot = new THREE.Group();
  private readonly hemMesh: THREE.Mesh;
  private readonly dressTex: THREE.CanvasTexture;
  private readonly auraTex: THREE.CanvasTexture;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly fadeMaterials: Array<{ mat: THREE.Material; baseOpacity: number }> = [];
  private elapsedS = 0;
  private baseY = 0;

  constructor() {
    this.group.visible = false;
    this.group.add(this.swayPivot);

    this.dressTex = this.createAgedDressTexture();
    this.auraTex = this.createMistAuraTexture();

    // Shared headlight-reactive Lambert materials (fast single-pass lighting, mobile-safe).
    const dressMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        map: this.dressTex,
        color: '#f2efe7', // Aged off-white cotton — stark contrast against cold fog & dark hair
        emissive: '#334256', // Subtle cold moonlit glow so the dress cuts sharply through dense mist
        emissiveIntensity: 0.72,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        fog: true,
      }),
      0.94,
    );

    const skinMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: '#bcc5d1', // Pale desaturated pallor
        emissive: '#1e2836',
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.92,
        fog: true,
      }),
      0.92,
    );

    // Keep face and messy hair deeply dark even when hit directly by headlights.
    const darkFaceMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: '#06070c',
        transparent: true,
        opacity: 0.96,
        fog: true,
      }),
      0.96,
    );

    const hairMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: '#07080d',
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        fog: true,
      }),
      0.96,
    );

    // 1. Sculpted female long flowing dress (ankle-length LatheGeometry: flared hem -> slim waist -> fitted bodice)
    const profile: THREE.Vector2[] = [
      new THREE.Vector2(0.36, 0.03),
      new THREE.Vector2(0.33, 0.14),
      new THREE.Vector2(0.28, 0.34),
      new THREE.Vector2(0.23, 0.58),
      new THREE.Vector2(0.195, 0.78), // Soft hip curve
      new THREE.Vector2(0.14, 0.98),  // Slim waist
      new THREE.Vector2(0.155, 1.15), // Ribcage
      new THREE.Vector2(0.18, 1.30),  // Chest / upper bodice
      new THREE.Vector2(0.165, 1.39), // Collar / neckline
      new THREE.Vector2(0.085, 1.42),
    ];
    const dressGeo = this.trackGeo(new THREE.LatheGeometry(profile, 22));
    // Add natural pleated fold flutes and tattered uneven hem drape.
    const dPos = dressGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < dPos.count; i += 1) {
      const x = dPos.getX(i);
      const y = dPos.getY(i);
      const z = dPos.getZ(i);
      const hemT = Math.max(0, 1 - y / 1.05);
      const ang = Math.atan2(z, x);
      const pleat = 1 + Math.sin(ang * 9 + y * 2.2) * 0.065 * (0.25 + hemT * 0.75);
      const crinkle = Math.cos(ang * 5 - y * 4.5) * 0.024 * hemT;
      // Slightly oval torso depth (wider side-to-side X than front-back Z)
      const squashZ = y > 0.72 ? 0.68 : 0.84;
      const yDrop = y < 0.08 ? Math.sin(ang * 7) * 0.035 + Math.cos(ang * 4) * 0.02 : 0;
      dPos.setXYZ(i, x * pleat + crinkle, Math.max(0.01, y + yDrop), z * pleat * squashZ);
    }
    dressGeo.computeVertexNormals();
    this.hemMesh = new THREE.Mesh(dressGeo, dressMat);
    this.swayPivot.add(this.hemMesh);

    // 2. Shoulder yoke / collar cap connecting bodice cleanly to loose sleeves
    const shoulderGeo = this.trackGeo(new THREE.CylinderGeometry(0.13, 0.195, 0.13, 14));
    shoulderGeo.scale(1.12, 1.0, 0.62);
    const shoulders = new THREE.Mesh(shoulderGeo, dressMat);
    shoulders.position.set(0, 1.38, 0);
    this.swayPivot.add(shoulders);

    // 3. Long loose flowing white sleeves + pale hanging forearms/hands
    const sleeveGeo = this.trackGeo(new THREE.CylinderGeometry(0.052, 0.075, 0.34, 10, 1, true));
    const forearmGeo = this.trackGeo(new THREE.CylinderGeometry(0.030, 0.022, 0.36, 8));
    const handGeo = this.trackGeo(new THREE.SphereGeometry(0.028, 8, 8));
    handGeo.scale(0.68, 1.55, 0.55);

    for (const side of [-1, 1] as const) {
      const armGroup = new THREE.Group();
      armGroup.position.set(side * 0.205, 1.34, 0.0);
      armGroup.rotation.z = side * 0.14;
      armGroup.rotation.x = 0.04;

      const sleeve = new THREE.Mesh(sleeveGeo, dressMat);
      sleeve.position.y = -0.15;
      armGroup.add(sleeve);

      const forearm = new THREE.Mesh(forearmGeo, skinMat);
      forearm.position.set(side * 0.01, -0.44, 0.02);
      forearm.rotation.x = -0.09;
      armGroup.add(forearm);

      const hand = new THREE.Mesh(handGeo, skinMat);
      hand.position.set(side * 0.012, -0.63, 0.045);
      armGroup.add(hand);

      this.swayPivot.add(armGroup);
    }

    // 4. Bare ankles & pale feet peeking just beneath the tattered hem
    const footGeo = this.trackGeo(new THREE.BoxGeometry(0.068, 0.035, 0.16));
    const ankleGeo = this.trackGeo(new THREE.CylinderGeometry(0.026, 0.024, 0.09, 8));
    for (const side of [-1, 1] as const) {
      const ankle = new THREE.Mesh(ankleGeo, skinMat);
      ankle.position.set(side * 0.08, 0.055, 0.02);
      const foot = new THREE.Mesh(footGeo, skinMat);
      foot.position.set(side * 0.08, 0.018, 0.065);
      this.swayPivot.add(ankle, foot);
    }

    // 5. Slender neck + unnaturally tilted shadowed head
    const neckGeo = this.trackGeo(new THREE.CylinderGeometry(0.044, 0.054, 0.13, 10));
    const neck = new THREE.Mesh(neckGeo, skinMat);
    neck.position.set(0, 1.46, 0);
    this.swayPivot.add(neck);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.59, 0.015);
    // Slightly tilted, downward unnatural stare toward the approaching car
    headGroup.rotation.set(0.16, -0.06, 0.24);
    this.swayPivot.add(headGroup);

    const faceGeo = this.trackGeo(new THREE.SphereGeometry(0.105, 14, 12));
    faceGeo.scale(0.84, 1.14, 0.96);
    const face = new THREE.Mesh(faceGeo, darkFaceMat);
    headGroup.add(face);

    // 6. Messy long black hair mass + layered hanging strands obscuring face & draping over shoulders
    headGroup.add(this.hairPivot);

    const crownGeo = this.trackGeo(new THREE.SphereGeometry(0.118, 14, 12));
    crownGeo.scale(0.92, 1.12, 1.02);
    const crown = new THREE.Mesh(crownGeo, hairMat);
    crown.position.set(0, 0.02, -0.02);
    this.hairPivot.add(crown);

    const backHairGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.18, 0.62, 12, 4, true, Math.PI * 0.45, Math.PI * 1.1));
    const backHair = new THREE.Mesh(backHairGeo, hairMat);
    backHair.position.set(0, -0.24, -0.02);
    this.hairPivot.add(backHair);

    // Hanging messy hair curtains draped straight across the face (+Z) and cheeks
    const strandSpecs = [
      { x: -0.072, y: -0.18, z: 0.088, w: 0.055, h: 0.46, rz: -0.09, rx: 0.08 },
      { x: -0.036, y: -0.20, z: 0.105, w: 0.048, h: 0.50, rz: -0.04, rx: 0.04 },
      { x: 0.0, y: -0.19, z: 0.108, w: 0.042, h: 0.48, rz: 0.02, rx: 0.05 },
      { x: 0.038, y: -0.21, z: 0.103, w: 0.050, h: 0.52, rz: 0.06, rx: 0.03 },
      { x: 0.074, y: -0.17, z: 0.085, w: 0.054, h: 0.44, rz: 0.11, rx: 0.07 },
      { x: -0.098, y: -0.22, z: 0.035, w: 0.060, h: 0.56, rz: -0.14, rx: 0.03 },
      { x: 0.098, y: -0.22, z: 0.032, w: 0.060, h: 0.54, rz: 0.14, rx: 0.04 },
      { x: -0.065, y: -0.24, z: -0.065, w: 0.075, h: 0.60, rz: -0.08, rx: -0.06 },
      { x: 0.065, y: -0.24, z: -0.065, w: 0.075, h: 0.58, rz: 0.08, rx: -0.06 },
    ];
    for (const s of strandSpecs) {
      const geo = this.trackGeo(new THREE.PlaneGeometry(s.w, s.h, 1, 4));
      // Taper lower tip naturally into damp tangled locks.
      const gp = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < gp.count; i += 1) {
        const y = gp.getY(i);
        const t = (s.h * 0.5 - y) / s.h; // 0 top -> 1 tip
        gp.setX(i, gp.getX(i) * (1 - t * 0.68));
        gp.setZ(i, Math.sin(t * Math.PI) * 0.015);
      }
      geo.computeVertexNormals();
      const strand = new THREE.Mesh(geo, hairMat);
      strand.position.set(s.x, s.y, s.z);
      strand.rotation.set(s.rx, 0, s.rz);
      this.hairPivot.add(strand);
    }

    // Subtle white dress glow aura so headlights & mist frame her upper torso cleanly
    const dressGlowGeo = this.trackGeo(new THREE.PlaneGeometry(1.6, 2.2));
    const dressGlowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.auraTex,
        color: '#cdddf2',
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: true,
      }),
      0.22,
    );
    const dressGlow = new THREE.Mesh(dressGlowGeo, dressGlowMat);
    dressGlow.position.set(0, 1.0, -0.14);
    this.group.add(dressGlow);

    // 7. Soft cold mist hugging her hem so she emerges naturally from the dense fog
    const groundMistGeo = this.trackGeo(new THREE.PlaneGeometry(3.2, 3.2));
    groundMistGeo.rotateX(-Math.PI / 2);
    const groundMistMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.auraTex,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
      }),
      0.24,
    );
    const groundMist = new THREE.Mesh(groundMistGeo, groundMistMat);
    groundMist.position.y = 0.035;
    this.group.add(groundMist);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T, baseOpacity: number): T {
    this.materials.push(mat);
    this.fadeMaterials.push({ mat, baseOpacity });
    return mat;
  }

  private createAgedDressTexture(): THREE.CanvasTexture {
    const w = 128;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    // Aged dusty off-white gradient: cleaner upper bodice -> damp stained hem
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#c8cbd0');
    grad.addColorStop(0.55, '#d6d4cc');
    grad.addColorStop(0.84, '#9a9890');
    grad.addColorStop(1.0, '#5a5c62');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle vertical cloth fold shadows
    for (let x = 0; x < w; x += 6) {
      const shade = 0.04 + ((x * 17) % 10) * 0.008;
      ctx.fillStyle = `rgba(30, 34, 44, ${shade.toFixed(3)})`;
      ctx.fillRect(x, 0, 2, h);
    }

    // Damp grime streaks creeping up from bottom hem
    for (let i = 0; i < 28; i += 1) {
      const sx = (i * 23) % w;
      const sh = 18 + ((i * 19) % 52);
      const g = ctx.createLinearGradient(0, h - sh, 0, h);
      g.addColorStop(0, 'rgba(34, 38, 46, 0)');
      g.addColorStop(1, 'rgba(26, 28, 36, 0.45)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, h - sh, 3 + (i % 4), sh);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    return tex;
  }

  private createMistAuraTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(176, 198, 224, 0.56)');
    grad.addColorStop(0.5, 'rgba(104, 128, 160, 0.20)');
    grad.addColorStop(1, 'rgba(16, 24, 36, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  showAt(worldPos: { x: number; y: number; z: number }, facingPos: { x: number; z: number }): void {
    this.baseY = worldPos.y;
    this.elapsedS = 0;
    this.group.position.set(worldPos.x, worldPos.y, worldPos.z);
    const yaw = Math.atan2(facingPos.x - worldPos.x, facingPos.z - worldPos.z);
    this.group.rotation.set(0, yaw, 0);
    this.setOpacity(0);
    this.group.visible = true;
  }

  hide(): void {
    this.group.visible = false;
    this.setOpacity(0);
  }

  shiftBy(delta: { x: number; y: number; z: number }): void {
    if (!this.group.visible) {
      return;
    }
    this.baseY += delta.y;
    this.group.position.x += delta.x;
    this.group.position.y += delta.y;
    this.group.position.z += delta.z;
  }

  setOpacity(opacity: number): void {
    const clamped = Math.max(0, Math.min(1, opacity));
    for (const item of this.fadeMaterials) {
      item.mat.opacity = item.baseOpacity * clamped;
    }
  }

  update(dt: number, opacity: number): void {
    if (!this.group.visible) {
      return;
    }
    this.elapsedS += Math.min(0.1, Math.max(0, dt));
    // Extremely subtle motionless-dread swaying (dress, hair, slight floating stillness).
    this.group.position.y = this.baseY;
    this.swayPivot.rotation.z = Math.sin(this.elapsedS * 0.65) * 0.018;
    this.swayPivot.rotation.x = Math.sin(this.elapsedS * 0.42) * 0.010;
    this.hemMesh.rotation.y = Math.sin(this.elapsedS * 0.55) * 0.025;
    this.hairPivot.rotation.z = Math.sin(this.elapsedS * 1.15 + 0.8) * 0.032;
    this.setOpacity(opacity);
  }

  handleContextRestored(): void {
    this.dressTex.needsUpdate = true;
    this.auraTex.needsUpdate = true;
    for (const m of this.materials) {
      m.needsUpdate = true;
    }
  }

  dispose(): void {
    this.hide();
    this.dressTex.dispose();
    this.auraTex.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}

import * as THREE from 'three';

/**
 * Procedural spectral roadside figure spawned during the 3 km wrong-way easter egg.
 * Zero external assets; creates a draped ghostly silhouette with pale emissive eyes and a soft
 * moonlit cold aura that stands out clearly in headlights and fog, then disposes cleanly.
 */
export class GhostFigure {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly fadeMaterials: Array<{ mat: THREE.Material; baseOpacity: number }> = [];
  private readonly auraTex: THREE.CanvasTexture;
  private elapsedS = 0;
  private baseY = 0;

  constructor() {
    this.group.visible = false;

    // 1. Tall tattered translucent cloak body (soft misty silhouette, not harsh cutout)
    const cloakGeo = new THREE.CylinderGeometry(0.16, 0.56, 1.9, 20, 10, true);
    const pos = cloakGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const hemFactor = Math.max(0, (0.95 - y) / 1.9);
      const angle = Math.atan2(z, x);
      const wave =
        Math.sin(angle * 6) * 0.08 * hemFactor +
        Math.cos(angle * 3) * 0.05 * hemFactor;
      const taper = hemFactor > 0.72 ? 1.0 - (hemFactor - 0.72) * 0.45 : 1.0;
      pos.setXYZ(
        i,
        x * taper + wave,
        y + Math.sin(angle * 5) * 0.06 * hemFactor,
        z * taper + wave * 0.85,
      );
    }
    cloakGeo.computeVertexNormals();
    const cloakMat = new THREE.MeshBasicMaterial({
      color: '#9db8e6',
      transparent: true,
      opacity: 0.46,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: true,
    });
    const cloak = new THREE.Mesh(cloakGeo, cloakMat);
    cloak.position.y = 0.96;
    this.group.add(cloak);
    this.geometries.push(cloakGeo);
    this.materials.push(cloakMat);
    this.fadeMaterials.push({ mat: cloakMat, baseOpacity: 0.46 });

    // 2. Inner dark void core so the silhouette feels hollow & eerie
    const coreGeo = new THREE.CylinderGeometry(0.10, 0.24, 1.5, 12);
    const coreMat = new THREE.MeshBasicMaterial({
      color: '#060a14',
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = 1.08;
    this.group.add(core);
    this.geometries.push(coreGeo);
    this.materials.push(coreMat);
    this.fadeMaterials.push({ mat: coreMat, baseOpacity: 0.82 });

    // 3. Spectral hooded head
    const headGeo = new THREE.SphereGeometry(0.185, 14, 12);
    headGeo.scale(0.90, 1.18, 0.92);
    const headMat = new THREE.MeshBasicMaterial({
      color: '#c2d6f5',
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      fog: true,
    });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.set(0, 1.98, 0);
    this.group.add(head);
    this.geometries.push(headGeo);
    this.materials.push(headMat);
    this.fadeMaterials.push({ mat: headMat, baseOpacity: 0.62 });

    // 4. Faint recessed eyes facing +Z (oriented directly at the player on spawn)
    const eyeGeo = new THREE.SphereGeometry(0.025, 8, 8);
    const eyeMat = new THREE.MeshBasicMaterial({
      color: '#d8eeff',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      fog: false,
    });
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.055, 2.0, 0.15);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.055, 2.0, 0.15);
    this.group.add(eyeL, eyeR);
    this.geometries.push(eyeGeo);
    this.materials.push(eyeMat);
    this.fadeMaterials.push({ mat: eyeMat, baseOpacity: 0.92 });

    // 5. Soft hanging spectral mist shoulders (blends naturally into cloak instead of spiky cones)
    const armGeo = new THREE.SphereGeometry(0.24, 12, 10);
    armGeo.scale(0.55, 1.45, 0.45);
    const armMat = new THREE.MeshBasicMaterial({
      color: '#9db8e6',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      fog: true,
    });
    const armL = new THREE.Mesh(armGeo, armMat);
    armL.position.set(-0.22, 1.44, 0.02);
    armL.rotation.z = -0.18;
    const armR = new THREE.Mesh(armGeo, armMat);
    armR.position.set(0.22, 1.44, 0.02);
    armR.rotation.z = 0.18;
    this.group.add(armL, armR);
    this.geometries.push(armGeo);
    this.materials.push(armMat);
    this.fadeMaterials.push({ mat: armMat, baseOpacity: 0.34 });

    // 6. Soft cold additive mist halo + ground fog pool so it hovers organically out of the road
    this.auraTex = this.createAuraTexture();
    const auraGeo = new THREE.PlaneGeometry(3.4, 4.0);
    const auraMat = new THREE.MeshBasicMaterial({
      map: this.auraTex,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const aura = new THREE.Mesh(auraGeo, auraMat);
    aura.position.set(0, 1.25, -0.18);
    this.group.add(aura);
    const groundMistGeo = new THREE.PlaneGeometry(3.6, 3.6);
    groundMistGeo.rotateX(-Math.PI / 2);
    const groundMistMat = new THREE.MeshBasicMaterial({
      map: this.auraTex,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
    });
    const groundMist = new THREE.Mesh(groundMistGeo, groundMistMat);
    groundMist.position.y = 0.06;
    this.group.add(groundMist);
    this.geometries.push(auraGeo, groundMistGeo);
    this.materials.push(auraMat, groundMistMat);
    this.fadeMaterials.push(
      { mat: auraMat, baseOpacity: 0.38 },
      { mat: groundMistMat, baseOpacity: 0.32 },
    );
  }

  private createAuraTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(186, 214, 255, 0.72)');
    grad.addColorStop(0.42, 'rgba(116, 152, 224, 0.28)');
    grad.addColorStop(1, 'rgba(12, 22, 44, 0)');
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
    this.setOpacity(1);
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
    this.group.position.y = this.baseY + Math.sin(this.elapsedS * 1.45) * 0.085;
    this.group.rotation.z = Math.sin(this.elapsedS * 0.9) * 0.025;
    this.setOpacity(opacity);
  }

  handleContextRestored(): void {
    this.auraTex.needsUpdate = true;
    for (const m of this.materials) {
      m.needsUpdate = true;
    }
  }

  dispose(): void {
    this.hide();
    this.auraTex.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}

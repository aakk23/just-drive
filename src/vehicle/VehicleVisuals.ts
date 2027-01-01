import * as THREE from 'three';
import {
  createHeadlightGlowTexture,
  createRedReflectionTexture,
  createTaillightHaloTexture,
} from '../environment/ProceduralTextures.ts';
import { DEFAULT_VEHICLE_CONFIG } from './VehicleConfig.ts';
import type { VehicleTelemetry } from './VehicleDynamics.ts';
import { loadOptionalGlbVehicle, type LoadedGlbVehicle } from './GlbVehicleLoader.ts';
import { PorscheGaugeCluster } from './PorscheGaugeCluster.ts';
import {
  DEFAULT_PLAYER_CAR_COLOR,
  PLAYER_CAR_COLOR_MAP,
  type PlayerCarColorId,
} from './vehicleColors.ts';

/**
 * Sculpted dark metallic touring sedan + night first-person cockpit interior.
 * Built cleanly with procedural Three.js geometry (zero unverified third-party assets).
 *
 * Physical bounding dimensions, wheel anchor offsets, and cockpit anchor position
 * match Milestone 1/2 exactly — zero physics or driving changes!
 */
export class VehicleVisuals {
  readonly root = new THREE.Group();
  readonly cockpitAnchor = new THREE.Object3D();

  private readonly exteriorUpperGroup = new THREE.Group();
  private readonly proceduralExteriorGroup = new THREE.Group();
  private readonly paintMat: THREE.MeshPhysicalMaterial;
  private playerCarColor: PlayerCarColorId = DEFAULT_PLAYER_CAR_COLOR;
  private readonly hoodMesh: THREE.Mesh;
  private glbVehicle: LoadedGlbVehicle | null = null;
  private porscheGauges: PorscheGaugeCluster | null = null;
  private currentEnvMap: THREE.Texture | null = null;
  private currentMirrorTex: THREE.Texture | null = null;
  private visualMode: 'procedural' | 'glb' = 'procedural';
  private currentCameraMode: 'cockpit' | 'chase' = 'cockpit';
  private roadWetness = 0.35;
  private readonly cockpitGroup = new THREE.Group();
  private readonly steeringWheelPivot = new THREE.Group();
  private readonly wheelPivots: THREE.Group[] = [];
  private readonly wheelMeshes: THREE.Mesh[] = [];
  private readonly headlightLeft: THREE.SpotLight;
  private readonly headlightRight: THREE.SpotLight;
  private readonly headlightTargets: THREE.Object3D[] = [];
  private readonly headlightLensMeshes: THREE.Mesh[] = [];
  private readonly headlightCones: THREE.Mesh[] = [];
  private readonly headlightBeamMats: THREE.MeshBasicMaterial[] = [];
  private fogScatterFactor = 0;
  private readonly tailLightMat: THREE.MeshStandardMaterial;
  private readonly tailGlowMat: THREE.MeshBasicMaterial;
  private readonly tailReflectionMesh: THREE.Mesh;
  private readonly tailReflectionMat: THREE.MeshBasicMaterial;
  private readonly dashCanvas: HTMLCanvasElement;
  private readonly dashCtx: CanvasRenderingContext2D | null;
  private readonly dashTexture: THREE.CanvasTexture;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly envMaterials: Array<THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial> = [];
  private readonly textures: THREE.Texture[] = [];

  private headlightsOn = true;
  private lastDashRedrawMs = 0;
  private readonly prevQuatScratch = new THREE.Quaternion();
  private readonly currQuatScratch = new THREE.Quaternion();

  constructor() {
    // PRESERVED EXACT cockpit camera viewpoint (locked by visual identity spec §7).
    this.cockpitAnchor.position.set(-0.36, 1.13, -0.18);
    this.root.add(this.cockpitAnchor);

    // Rich metallic paint with satin clearcoat (matches persisted player car colour; no right-hood hotspot).
    const paintMat = this.trackEnvMat(
      new THREE.MeshPhysicalMaterial({
        color: PLAYER_CAR_COLOR_MAP[this.playerCarColor].hex,
        roughness: 0.44,
        metalness: 0.52,
        clearcoat: 0.24,
        clearcoatRoughness: 0.42,
      }),
    );
    this.paintMat = paintMat;
    const bodyAccentMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: '#111722',
      }),
    );
    const chromeMat = this.trackEnvMat(
      new THREE.MeshStandardMaterial({
        color: '#a8b8cc',
        roughness: 0.22,
        metalness: 0.92,
      }),
    );
    const darkTrimMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: '#202b3d',
      }),
    );
    const dashSoftMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: '#26344b',
      }),
    );
    const tireMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: '#121418',
      }),
    );
    const rimMat = this.trackEnvMat(
      new THREE.MeshStandardMaterial({
        color: '#7f8ea3',
        roughness: 0.28,
        metalness: 0.88,
      }),
    );
    const glassMat = this.trackEnvMat(
      new THREE.MeshStandardMaterial({
        color: '#0a111c',
        roughness: 0.08,
        metalness: 0.82,
        transparent: true,
        opacity: 0.86,
      }),
    );
    const mirrorGlassMat = this.trackEnvMat(
      new THREE.MeshStandardMaterial({
        color: '#25344d',
        emissive: '#0c1628',
        emissiveIntensity: 0.4,
        roughness: 0.08,
        metalness: 0.95,
      }),
    );
    this.tailLightMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ff2636',
        emissive: '#ff1e2d',
        emissiveIntensity: 2.6,
        roughness: 0.18,
      }),
    );
    const haloTex = createTaillightHaloTexture();
    this.textures.push(haloTex);
    this.tailGlowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: haloTex,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const lensMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        emissive: '#dcebff',
        emissiveIntensity: 2.8,
        roughness: 0.15,
      }),
    );

    // --- Sculpted Lower Chassis & Body Panels (hidden cleanly in chase view when GLB sedan loads) ---
    // Main sculpted lower body shell
    const lowerCoreGeo = this.trackGeo(new THREE.BoxGeometry(1.76, 0.38, 4.30));
    const lowerCore = new THREE.Mesh(lowerCoreGeo, paintMat);
    lowerCore.position.set(0, 0.38, 0.02);
    this.proceduralExteriorGroup.add(lowerCore);

    // Side rocker skirts & subtle flared shoulder haunches (gives realistic sedan stance)
    const skirtGeo = this.trackGeo(new THREE.BoxGeometry(1.88, 0.14, 2.55));
    const skirt = new THREE.Mesh(skirtGeo, bodyAccentMat);
    skirt.position.set(0, 0.22, 0.0);
    this.proceduralExteriorGroup.add(skirt);

    const haunchGeo = this.trackGeo(new THREE.BoxGeometry(1.86, 0.26, 4.18));
    const haunch = new THREE.Mesh(haunchGeo, paintMat);
    haunch.position.set(0, 0.56, 0.04);
    this.proceduralExteriorGroup.add(haunch);

    // Sculpted gently sloped hood / bonnet (shared between cockpit view & procedural exterior)
    const hoodGeo = this.trackGeo(new THREE.BoxGeometry(1.68, 0.14, 1.56));
    this.hoodMesh = new THREE.Mesh(hoodGeo, paintMat);
    this.hoodMesh.position.set(0, 0.69, -1.36);
    this.hoodMesh.rotation.x = 0.075;
    this.root.add(this.hoodMesh);

    // Front bumper & grille accent
    const frontBumperGeo = this.trackGeo(new THREE.BoxGeometry(1.82, 0.26, 0.26));
    const frontBumper = new THREE.Mesh(frontBumperGeo, paintMat);
    frontBumper.position.set(0, 0.34, -2.14);
    this.proceduralExteriorGroup.add(frontBumper);
    const grilleGeo = this.trackGeo(new THREE.BoxGeometry(0.92, 0.16, 0.04));
    const grille = new THREE.Mesh(grilleGeo, bodyAccentMat);
    grille.position.set(0, 0.38, -2.26);
    this.proceduralExteriorGroup.add(grille);

    // Rear bumper + lower diffuser + twin subtle exhaust tips
    const rearBumperGeo = this.trackGeo(new THREE.BoxGeometry(1.86, 0.32, 0.26));
    const rearBumper = new THREE.Mesh(rearBumperGeo, paintMat);
    rearBumper.position.set(0, 0.36, 2.15);
    this.proceduralExteriorGroup.add(rearBumper);

    const diffuserGeo = this.trackGeo(new THREE.BoxGeometry(1.48, 0.14, 0.12));
    const diffuser = new THREE.Mesh(diffuserGeo, bodyAccentMat);
    diffuser.position.set(0, 0.22, 2.24);
    this.proceduralExteriorGroup.add(diffuser);

    const exhaustGeo = this.trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 12));
    exhaustGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1] as const) {
      const pipe = new THREE.Mesh(exhaustGeo, chromeMat);
      pipe.position.set(side * 0.56, 0.22, 2.27);
      this.proceduralExteriorGroup.add(pipe);
    }

    // --- Exterior Upper Greenhouse & Fastback Coupe-Sedan Profile (hidden in cockpit) ---
    // Extruded side profile gives authentic sloped windshield, arched roof & fastback rear glass!
    const roofProfile = new THREE.Shape();
    roofProfile.moveTo(-0.88, 0.72); // front cowl
    roofProfile.lineTo(-0.26, 1.24); // windshield rake
    roofProfile.quadraticCurveTo(0.28, 1.32, 0.86, 1.20); // arched roofline
    roofProfile.lineTo(1.56, 0.80); // sleek fastback rear window slope
    roofProfile.lineTo(2.12, 0.74); // trunk lid
    roofProfile.lineTo(2.12, 0.62); // rear edge
    roofProfile.lineTo(-0.88, 0.62); // base
    roofProfile.closePath();

    const cabinGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(roofProfile, {
        depth: 1.50,
        bevelEnabled: true,
        bevelSegments: 2,
        steps: 1,
        bevelSize: 0.055,
        bevelThickness: 0.055,
      }),
    );
    // Align profile X (+ = rear) with world +Z (+ = rear), centered on X=0.
    cabinGeo.rotateY(-Math.PI / 2);
    cabinGeo.translate(0.75, 0, 0);
    const cabinMesh = new THREE.Mesh(cabinGeo, paintMat);
    this.exteriorUpperGroup.add(cabinMesh);

    // Tinted curved rear window inset
    const rearGlassGeo = this.trackGeo(new THREE.PlaneGeometry(1.30, 0.74));
    const rearGlass = new THREE.Mesh(rearGlassGeo, glassMat);
    rearGlass.position.set(0, 1.03, 1.24);
    rearGlass.rotation.x = -0.96;
    this.exteriorUpperGroup.add(rearGlass);

    // Side greenhouse window bands
    const sideGlassGeo = this.trackGeo(new THREE.BoxGeometry(1.62, 0.30, 1.48));
    const sideGlass = new THREE.Mesh(sideGlassGeo, glassMat);
    sideGlass.position.set(0, 0.99, 0.28);
    this.exteriorUpperGroup.add(sideGlass);

    // Subtle trunk deck lip spoiler & shark-fin antenna
    const spoilerGeo = this.trackGeo(new THREE.BoxGeometry(1.54, 0.045, 0.14));
    const spoiler = new THREE.Mesh(spoilerGeo, bodyAccentMat);
    spoiler.position.set(0, 0.81, 2.08);
    this.exteriorUpperGroup.add(spoiler);

    const finGeo = this.trackGeo(new THREE.BoxGeometry(0.04, 0.09, 0.16));
    const fin = new THREE.Mesh(finGeo, paintMat);
    fin.position.set(0, 1.32, 0.62);
    fin.rotation.x = -0.25;
    this.exteriorUpperGroup.add(fin);

    // Chrome brand badge ring centered on rear deck
    const badgeGeo = this.trackGeo(new THREE.TorusGeometry(0.048, 0.008, 8, 20));
    const badge = new THREE.Mesh(badgeGeo, chromeMat);
    badge.position.set(0, 0.69, 2.185);
    this.exteriorUpperGroup.add(badge);

    this.root.add(this.exteriorUpperGroup);

    // --- Signature LED Wraparound Taillights + Soft Red Glow + "ENDLESS" Plate ---
    const tailOuterGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.055, 0.06));
    const tailBottomGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.032, 0.06));
    const tailSideGeo = this.trackGeo(new THREE.BoxGeometry(0.05, 0.10, 0.06));
    const tailGlowGeo = this.trackGeo(new THREE.PlaneGeometry(0.68, 0.30));

    for (const side of [-1, 1] as const) {
      const topBar = new THREE.Mesh(tailOuterGeo, this.tailLightMat);
      topBar.position.set(side * 0.62, 0.69, 2.17);
      const lowBar = new THREE.Mesh(tailBottomGeo, this.tailLightMat);
      lowBar.position.set(side * 0.66, 0.615, 2.17);
      const sideBar = new THREE.Mesh(tailSideGeo, this.tailLightMat);
      sideBar.position.set(side * 0.825, 0.652, 2.16);
      const glow = new THREE.Mesh(tailGlowGeo, this.tailGlowMat);
      glow.position.set(side * 0.64, 0.65, 2.21);
      this.proceduralExteriorGroup.add(topBar, lowBar, sideBar, glow);
    }

    // Backlit "ENDLESS" rear license plate
    const plateTex = this.createLicensePlateTexture();
    const plateMat = this.trackMat(new THREE.MeshBasicMaterial({ map: plateTex }));
    const plateGeo = this.trackGeo(new THREE.PlaneGeometry(0.44, 0.125));
    const plateMesh = new THREE.Mesh(plateGeo, plateMat);
    plateMesh.position.set(0, 0.56, 2.195);
    this.proceduralExteriorGroup.add(plateMesh);

    // Subtle red taillight reflection pool streaking across damp asphalt behind car!
    const reflTex = createRedReflectionTexture();
    this.textures.push(reflTex);
    this.tailReflectionMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: reflTex,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const reflGeo = this.trackGeo(new THREE.PlaneGeometry(2.6, 5.6));
    reflGeo.rotateX(-Math.PI / 2);
    this.tailReflectionMesh = new THREE.Mesh(reflGeo, this.tailReflectionMat);
    this.tailReflectionMesh.position.set(0, -0.56, 4.4);
    this.root.add(this.tailReflectionMesh);

    // Front LED headlight lenses
    const lensGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.085, 0.06));
    const lensL = new THREE.Mesh(lensGeo, lensMat);
    lensL.position.set(-0.62, 0.49, -2.24);
    const lensR = new THREE.Mesh(lensGeo, lensMat);
    lensR.position.set(0.62, 0.49, -2.24);
    this.proceduralExteriorGroup.add(lensL, lensR);
    this.headlightLensMeshes.push(lensL, lensR);

    // Side mirrors (sculpted, visible in cockpit & procedural chase)
    const mirrorHousingGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 0.10, 0.14));
    const mirrorFaceGeo = this.trackGeo(new THREE.PlaneGeometry(0.18, 0.08));
    for (const side of [-1, 1] as const) {
      const mGroup = new THREE.Group();
      mGroup.position.set(side * 0.94, 0.87, -0.78);
      const housing = new THREE.Mesh(mirrorHousingGeo, paintMat);
      const face = new THREE.Mesh(mirrorFaceGeo, mirrorGlassMat);
      face.position.set(0, 0, 0.072);
      mGroup.add(housing, face);
      this.cockpitGroup.add(mGroup);
    }

    // --- Procedural First-Person Cockpit Interior (exact camera anchor preserved) ---
    const dashGeo = this.trackGeo(new THREE.BoxGeometry(1.64, 0.24, 0.58));
    const dash = new THREE.Mesh(dashGeo, dashSoftMat);
    dash.position.set(0, 0.78, -0.82);
    this.cockpitGroup.add(dash);

    const binnacleGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.13, 0.24));
    const binnacle = new THREE.Mesh(binnacleGeo, darkTrimMat);
    binnacle.position.set(-0.36, 0.94, -0.78);
    this.cockpitGroup.add(binnacle);

    // Cleanly padded dashboard canvas cluster (no LTS / KM/H rim clipping!)
    this.dashCanvas = document.createElement('canvas');
    this.dashCanvas.width = 512;
    this.dashCanvas.height = 192;
    this.dashCtx = this.dashCanvas.getContext('2d');
    this.dashTexture = new THREE.CanvasTexture(this.dashCanvas);
    this.dashTexture.colorSpace = THREE.SRGBColorSpace;
    const screenMat = this.trackMat(new THREE.MeshBasicMaterial({ map: this.dashTexture }));
    const screenGeo = this.trackGeo(new THREE.PlaneGeometry(0.24, 0.095));
    const screen = new THREE.Mesh(screenGeo, screenMat);
    screen.position.set(-0.36, 0.935, -0.65);
    screen.rotation.x = -0.14;
    this.cockpitGroup.add(screen);

    const consoleGeo = this.trackGeo(new THREE.BoxGeometry(0.26, 0.24, 0.95));
    const centerConsole = new THREE.Mesh(consoleGeo, darkTrimMat);
    centerConsole.position.set(0.0, 0.58, -0.45);
    this.cockpitGroup.add(centerConsole);

    const columnGeo = this.trackGeo(new THREE.CylinderGeometry(0.04, 0.045, 0.28, 10));
    const column = new THREE.Mesh(columnGeo, darkTrimMat);
    column.rotation.x = Math.PI / 2 - 0.35;
    column.position.set(-0.36, 0.85, -0.62);
    this.cockpitGroup.add(column);

    this.steeringWheelPivot.position.set(-0.36, 0.875, -0.50);
    this.steeringWheelPivot.rotation.x = -0.35;
    const rimGeo = this.trackGeo(new THREE.TorusGeometry(0.165, 0.017, 10, 28));
    const wheelRim = new THREE.Mesh(rimGeo, darkTrimMat);
    const hubGeo = this.trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16));
    const hub = new THREE.Mesh(hubGeo, dashSoftMat);
    hub.rotation.x = Math.PI / 2;
    const spokeGeo = this.trackGeo(new THREE.BoxGeometry(0.30, 0.024, 0.016));
    const spokeH = new THREE.Mesh(spokeGeo, darkTrimMat);
    const spokeVGeo = this.trackGeo(new THREE.BoxGeometry(0.03, 0.135, 0.016));
    const spokeV = new THREE.Mesh(spokeVGeo, darkTrimMat);
    spokeV.position.set(0, -0.075, 0);
    const markerGeo = this.trackGeo(new THREE.BoxGeometry(0.014, 0.024, 0.036));
    const markerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#93c5fd',
        emissive: '#3b82f6',
        emissiveIntensity: 0.65,
      }),
    );
    const marker = new THREE.Mesh(markerGeo, markerMat);
    marker.position.set(0, 0.165, 0);
    this.steeringWheelPivot.add(wheelRim, hub, spokeH, spokeV, marker);
    this.cockpitGroup.add(this.steeringWheelPivot);

    const pillarGeo = this.trackGeo(new THREE.BoxGeometry(0.068, 0.74, 0.08));
    for (const side of [-1, 1] as const) {
      const pillar = new THREE.Mesh(pillarGeo, darkTrimMat);
      pillar.position.set(side * 0.87, 1.18, -0.76);
      pillar.rotation.x = 0.62;
      pillar.rotation.z = side * 0.12;
      this.cockpitGroup.add(pillar);
    }
    const headerGeo = this.trackGeo(new THREE.BoxGeometry(1.92, 0.07, 0.18));
    const header = new THREE.Mesh(headerGeo, darkTrimMat);
    header.position.set(0, 1.50, -0.48);
    this.cockpitGroup.add(header);

    const rearMirrorGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.06, 0.03));
    const rearMirror = new THREE.Mesh(rearMirrorGeo, darkTrimMat);
    rearMirror.position.set(0, 1.38, -0.54);
    this.cockpitGroup.add(rearMirror);

    this.root.add(this.cockpitGroup);

    // --- 4 Detailed Multi-Spoke Wheels ---
    const radius = DEFAULT_VEHICLE_CONFIG.wheelRadius;
    const width = 0.25;
    const tireGeo = this.trackGeo(new THREE.CylinderGeometry(radius, radius, width, 24));
    tireGeo.rotateZ(Math.PI / 2);
    const rimCapGeo = this.trackGeo(new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width + 0.012, 16));
    rimCapGeo.rotateZ(Math.PI / 2);
    const spokeWGeo = this.trackGeo(new THREE.BoxGeometry(width + 0.025, radius * 1.18, 0.032));

    for (const spec of DEFAULT_VEHICLE_CONFIG.wheels) {
      const pivot = new THREE.Group();
      pivot.position.set(spec.anchor.x, -0.25, spec.anchor.z);
      const wheelMesh = new THREE.Mesh(tireGeo, tireMat);
      const rimMesh = new THREE.Mesh(rimCapGeo, bodyAccentMat);
      wheelMesh.add(rimMesh);
      for (let s = 0; s < 5; s += 1) {
        const sp = new THREE.Mesh(spokeWGeo, rimMat);
        sp.rotation.x = (s * Math.PI) / 5;
        wheelMesh.add(sp);
      }
      pivot.add(wheelMesh);
      this.root.add(pivot);
      this.wheelPivots.push(pivot);
      this.wheelMeshes.push(wheelMesh);
    }

    // --- Paired Headlight SpotLights (placed forward of bumper to avoid hood hotspot) ---
    this.headlightLeft = new THREE.SpotLight('#eef5ff', 76, 155, Math.PI / 5.2, 0.88, 1.65);
    this.headlightLeft.position.set(-0.62, 0.56, -2.30);
    this.headlightRight = new THREE.SpotLight('#eef5ff', 76, 155, Math.PI / 5.2, 0.88, 1.65);
    this.headlightRight.position.set(0.62, 0.56, -2.30);

    const targetL = new THREE.Object3D();
    targetL.position.set(-0.62, -0.32, -36);
    const targetR = new THREE.Object3D();
    targetR.position.set(0.62, -0.32, -36);
    this.headlightLeft.target = targetL;
    this.headlightRight.target = targetR;
    this.headlightTargets.push(targetL, targetR);
    this.root.add(this.headlightLeft, this.headlightRight, targetL, targetR);

    // Soft additive headlight beam & elongated wet-asphalt reflection sheets
    const beamTex = createHeadlightGlowTexture();
    this.textures.push(beamTex);
    const beamMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: beamTex,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.headlightBeamMats.push(beamMat);
    const beamGeo = this.trackGeo(new THREE.PlaneGeometry(8.4, 28));
    beamGeo.rotateX(-Math.PI / 2);
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.position.set(0, -0.52, -16.8);
    this.root.add(beamMesh);
    this.headlightCones.push(beamMesh);

    // Paired stretched headlight specular streaks reflecting along wet rain-slicked road
    const wetReflMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: beamTex,
        color: '#dbeafe',
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.headlightBeamMats.push(wetReflMat);
    const wetReflGeo = this.trackGeo(new THREE.PlaneGeometry(1.75, 42));
    wetReflGeo.rotateX(-Math.PI / 2);
    for (const side of [-1, 1] as const) {
      const streak = new THREE.Mesh(wetReflGeo, wetReflMat);
      streak.position.set(side * 0.68, -0.55, -24);
      this.root.add(streak);
      this.headlightCones.push(streak);
    }

    // Subtle twin headlight fog-scatter cones visible only in dense supernatural/encounter fog.
    const scatterMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: beamTex,
        color: '#c9dcf5',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    this.headlightBeamMats.push(scatterMat);
    const scatterGeo = this.trackGeo(new THREE.ConeGeometry(3.2, 22, 14, 1, true));
    scatterGeo.translate(0, -11, 0);
    scatterGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1] as const) {
      const cone = new THREE.Mesh(scatterGeo, scatterMat);
      cone.position.set(side * 0.62, 0.42, -2.35);
      cone.rotation.x = -0.04;
      cone.visible = false;
      this.root.add(cone);
      this.headlightCones.push(cone);
    }

    this.drawDashboard(0, 1, 800, true, false, false);
    this.root.add(this.proceduralExteriorGroup);
  }

  getVisualMode(): 'procedural' | 'glb' {
    return this.visualMode;
  }

  setWetness(wetness: number): void {
    this.roadWetness = Math.min(1, Math.max(0, wetness));
    // Boost headlight beam glow & stretched asphalt reflection streaks smoothly when rain wets road.
    if (this.headlightsOn) {
      const wetBoost = 76 + this.roadWetness * 22;
      this.headlightLeft.intensity = wetBoost;
      this.headlightRight.intensity = wetBoost;
    }
    if (this.headlightBeamMats[0]) {
      this.headlightBeamMats[0].opacity = 0.20 + this.roadWetness * 0.24;
    }
    if (this.headlightBeamMats[1]) {
      this.headlightBeamMats[1].opacity = 0.04 + this.roadWetness * 0.34;
    }
    this.updateFogScatterVisuals();
  }

  setFogScatter(factor: number): void {
    this.fogScatterFactor = Math.max(0, Math.min(1, factor));
    this.updateFogScatterVisuals();
  }

  private updateFogScatterVisuals(): void {
    const scatterMat = this.headlightBeamMats[2];
    if (!scatterMat) {
      return;
    }
    const active = this.headlightsOn && this.fogScatterFactor > 0.01;
    scatterMat.opacity = active ? this.fogScatterFactor * 0.14 : 0;
    const leftCone = this.headlightCones[3];
    const rightCone = this.headlightCones[4];
    if (leftCone) leftCone.visible = active;
    if (rightCone) rightCone.visible = active;
    if (this.headlightBeamMats[0] && this.headlightsOn) {
      this.headlightBeamMats[0].opacity = 0.20 + this.roadWetness * 0.24 + this.fogScatterFactor * 0.20;
    }
    if (this.headlightsOn) {
      const boosted = 76 + this.roadWetness * 22 + this.fogScatterFactor * 52;
      this.headlightLeft.intensity = boosted;
      this.headlightRight.intensity = boosted;
    }
  }

  /** Scope moonlit PMREM reflections exclusively to glossy exterior car materials. */
  setEnvMap(envMap: THREE.Texture | null): void {
    this.currentEnvMap = envMap;
    for (const mat of this.envMaterials) {
      mat.envMap = envMap;
      mat.envMapIntensity = envMap ? 0.92 : 0;
      mat.needsUpdate = true;
    }
    this.glbVehicle?.setEnvMap(envMap);
  }

  setMirrorTexture(texture: THREE.Texture | null): void {
    this.currentMirrorTex = texture;
    this.glbVehicle?.setMirrorTexture(texture);
  }

  getBodyColor(): PlayerCarColorId {
    return this.playerCarColor;
  }

  setBodyColor(colorId: PlayerCarColorId): void {
    this.playerCarColor = colorId;
    const spec = PLAYER_CAR_COLOR_MAP[colorId];
    this.paintMat.color.set(spec.hex);
    this.paintMat.needsUpdate = true;
    this.glbVehicle?.setBodyColor(colorId);
  }

  /** True when the loaded GLB provides its own complete cockpit interior. */
  usesGlbInterior(): boolean {
    return this.visualMode === 'glb' && Boolean(this.glbVehicle?.hasInterior);
  }

  async tryLoadGlbSedan(url?: string): Promise<boolean> {
    const loaded = await loadOptionalGlbVehicle(url);
    if (!loaded) {
      return false;
    }
    this.glbVehicle?.dispose();
    this.glbVehicle = loaded;
    this.glbVehicle.setEnvMap(this.currentEnvMap);
    this.glbVehicle.setMirrorTexture(this.currentMirrorTex);
    this.glbVehicle.setBodyColor(this.playerCarColor);

    // If GLB supplies its own interior (Porsche 718 Boxster T), move cockpit camera inside cabin!
    this.porscheGauges?.dispose();
    if (this.porscheGauges) {
      this.root.remove(this.porscheGauges.group);
      this.porscheGauges = null;
    }
    if (loaded.hasInterior && loaded.cockpitAnchorPos) {
      this.cockpitAnchor.position.copy(loaded.cockpitAnchorPos);
      this.porscheGauges = new PorscheGaugeCluster();
      this.root.add(this.porscheGauges.group);
    } else {
      // Fallback sculpted sedan (e.g. Mint exterior-only GLB) keeps locked anchor & adds LED taillights.
      this.cockpitAnchor.position.set(-0.36, 1.13, -0.18);
      const barGeo = this.trackGeo(new THREE.BoxGeometry(0.38, 0.042, 0.032));
      const haloGeo = this.trackGeo(new THREE.PlaneGeometry(0.76, 0.34));
      for (const side of [-1, 1] as const) {
        const bar = new THREE.Mesh(barGeo, this.tailLightMat);
        bar.position.set(side * 0.56, 0.145, 2.135);
        bar.rotation.y = side * 0.34;
        const halo = new THREE.Mesh(haloGeo, this.tailGlowMat);
        halo.position.set(side * 0.58, 0.145, 2.185);
        halo.rotation.y = side * 0.30;
        loaded.root.add(bar, halo);
      }
    }

    this.visualMode = 'glb';
    this.root.add(loaded.root);
    this.setCameraMode(this.currentCameraMode);
    return true;
  }

  setHeadlights(on: boolean): void {
    this.headlightsOn = on;
    const intensity = on ? 76 + this.roadWetness * 22 : 0;
    this.headlightLeft.intensity = intensity;
    this.headlightRight.intensity = intensity;
    for (const mesh of this.headlightLensMeshes) {
      const mat = mesh.material;
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.emissiveIntensity = on ? 2.4 : 0.05;
      }
    }
    for (const cone of this.headlightCones) {
      cone.visible = on;
    }
  }

  getHeadlightsOn(): boolean {
    return this.headlightsOn;
  }

  setCameraMode(mode: 'cockpit' | 'chase'): void {
    this.currentCameraMode = mode;
    const hasGlb = this.visualMode === 'glb' && this.glbVehicle !== null;
    const hasGlbInterior = hasGlb && Boolean(this.glbVehicle?.hasInterior);
    if (hasGlb && this.glbVehicle) {
      // Full-interior GLB (Porsche 718) renders in BOTH cockpit & chase views!
      this.glbVehicle.root.visible = hasGlbInterior ? true : mode === 'chase';
      this.proceduralExteriorGroup.visible = false;
      this.exteriorUpperGroup.visible = false;
      for (const p of this.wheelPivots) {
        p.visible = false;
      }
    } else {
      this.proceduralExteriorGroup.visible = true;
      this.exteriorUpperGroup.visible = mode === 'chase';
      for (const p of this.wheelPivots) {
        p.visible = true;
      }
    }
    this.hoodMesh.visible = !hasGlbInterior && (mode === 'cockpit' || !hasGlb);
    this.cockpitGroup.visible = !hasGlbInterior && mode === 'cockpit';
    if (this.porscheGauges) {
      this.porscheGauges.group.visible = hasGlbInterior && mode === 'cockpit';
    }
  }

  sync(
    telemetry: VehicleTelemetry,
    nowMs: number,
    prevTelemetry?: VehicleTelemetry | null,
    alpha = 1,
  ): void {
    const t = Math.min(1, Math.max(0, alpha));

    if (prevTelemetry && t < 1) {
      const px = prevTelemetry.position.x + (telemetry.position.x - prevTelemetry.position.x) * t;
      const py = prevTelemetry.position.y + (telemetry.position.y - prevTelemetry.position.y) * t;
      const pz = prevTelemetry.position.z + (telemetry.position.z - prevTelemetry.position.z) * t;
      this.root.position.set(px, py, pz);

      this.prevQuatScratch.set(
        prevTelemetry.rotation.x,
        prevTelemetry.rotation.y,
        prevTelemetry.rotation.z,
        prevTelemetry.rotation.w,
      );
      this.currQuatScratch.set(
        telemetry.rotation.x,
        telemetry.rotation.y,
        telemetry.rotation.z,
        telemetry.rotation.w,
      );
      this.root.quaternion.slerpQuaternions(this.prevQuatScratch, this.currQuatScratch, t);
    } else {
      this.root.position.set(telemetry.position.x, telemetry.position.y, telemetry.position.z);
      this.root.quaternion.set(
        telemetry.rotation.x,
        telemetry.rotation.y,
        telemetry.rotation.z,
        telemetry.rotation.w,
      );
    }

    const steerNorm = prevTelemetry
      ? prevTelemetry.steerNormalized + (telemetry.steerNormalized - prevTelemetry.steerNormalized) * t
      : telemetry.steerNormalized;

    this.steeringWheelPivot.rotation.z = -steerNorm * 1.15;
    if (this.glbVehicle?.steeringWheelPivot) {
      // Rotate Porsche interior steering wheel around its local axis (tilted smoothly with column).
      this.glbVehicle.steeringWheelPivot.rotation.z = steerNorm * 1.35;
    }

    // Brighten taillights & scale damp-road reflection dynamically with weather wetness.
    const braking = telemetry.brakeApplied > 0.1;
    this.tailLightMat.emissiveIntensity = braking ? 4.4 : 2.6;
    this.tailGlowMat.opacity = braking ? 0.92 : 0.58;
    const wetScale = 0.25 + this.roadWetness * 0.75;
    this.tailReflectionMat.opacity = (braking ? 0.96 : 0.72) * wetScale;
    this.glbVehicle?.setBrakeActive(braking, this.headlightsOn);

    const r = DEFAULT_VEHICLE_CONFIG.wheelRadius;
    for (let i = 0; i < 4; i += 1) {
      const wt = telemetry.wheels[i]!;
      const pw = prevTelemetry?.wheels[i];
      const spec = DEFAULT_VEHICLE_CONFIG.wheels[i]!;
      const pivot = this.wheelPivots[i]!;
      const mesh = this.wheelMeshes[i]!;

      const rayLen = pw ? pw.rayLength + (wt.rayLength - pw.rayLength) * t : wt.rayLength;
      const steerYaw = pw ? pw.steerAngleRad + (wt.steerAngleRad - pw.steerAngleRad) * t : wt.steerAngleRad;
      let spinAngle = wt.spinAngleRad;
      if (pw) {
        let spinDiff = (wt.spinAngleRad - pw.spinAngleRad + Math.PI) % (Math.PI * 2);
        if (spinDiff < 0) spinDiff += Math.PI * 2;
        spinDiff -= Math.PI;
        spinAngle = pw.spinAngleRad + spinDiff * t;
      }
      const wheelCenterOffset = -(rayLen - r);
      pivot.position.set(spec.anchor.x, spec.anchor.y + wheelCenterOffset, spec.anchor.z);
      pivot.rotation.y = steerYaw;
      mesh.rotation.x = spinAngle;

      // Sync optional GLB steer pivots, rolling wheels, and vertical suspension travel.
      const glb = this.glbVehicle;
      if (glb) {
        const steerPivot = glb.steerPivots[i];
        const glbWheel = glb.wheelNodes[i];
        const suspList = glb.suspensionGroups[i]!;
        const suspBases = glb.suspensionBaseYs[i]!;
        if (steerPivot) {
          steerPivot.rotation.y = steerYaw;
        } else if (glbWheel && i < 2) {
          glbWheel.rotation.y = steerYaw;
        }
        if (glbWheel) {
          glbWheel.rotation.x = spinAngle * glb.spinSign;
        }
        const deltaWorldY = Math.max(-0.08, Math.min(0.08, 0.61 - rayLen));
        const deltaLocalY = deltaWorldY / glb.modelScale;
        for (let k = 0; k < suspList.length; k += 1) {
          suspList[k]!.position.y = suspBases[k]! + deltaLocalY;
        }
      }
    }

    if (this.porscheGauges && this.porscheGauges.group.visible) {
      this.porscheGauges.update(
        {
          speedKmh: telemetry.speedKmh,
          rpm: telemetry.rpm,
          gear: telemetry.gear,
          distanceMeters: telemetry.distanceMeters,
          headingRad: telemetry.headingRad,
          headlightsOn: this.headlightsOn,
          absActive: telemetry.absActive,
          tcsActive: telemetry.tcsActive,
        },
        nowMs,
      );
    }

    if (this.cockpitGroup.visible && nowMs - this.lastDashRedrawMs >= 50) {
      this.lastDashRedrawMs = nowMs;
      this.drawDashboard(
        telemetry.speedKmh,
        telemetry.gear,
        telemetry.rpm,
        this.headlightsOn,
        telemetry.absActive,
        telemetry.tcsActive,
      );
    }
  }

  handleContextRestored(): void {
    for (const mat of this.materials) {
      mat.needsUpdate = true;
    }
    for (const tex of this.textures) {
      tex.needsUpdate = true;
    }
    this.dashTexture.needsUpdate = true;
    this.porscheGauges?.handleContextRestored();
    this.glbVehicle?.handleContextRestored();
  }

  private createLicensePlateTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 72;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#dfe6ef';
    ctx.fillRect(0, 0, 256, 72);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 250, 66);
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 38px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ENDLESS', 128, 39);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);
    return tex;
  }

  private drawDashboard(
    speedKmh: number,
    gear: number,
    rpm: number,
    headlightsOn: boolean,
    absActive: boolean,
    tcsActive: boolean,
  ): void {
    const ctx = this.dashCtx;
    if (!ctx) {
      return;
    }

    const w = this.dashCanvas.width;
    const h = this.dashCanvas.height;

    ctx.fillStyle = '#060a13';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(96, 165, 250, 0.25)';
    ctx.lineWidth = 3;
    ctx.strokeRect(6, 6, w - 12, h - 12);

    const rpmFrac = Math.min(1, Math.max(0, rpm / 6200));
    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.fillRect(48, 28, w - 96, 10);
    ctx.fillStyle = rpmFrac > 0.84 ? '#f87171' : '#60a5fa';
    ctx.fillRect(48, 28, (w - 96) * rpmFrac, 10);

    // Tighter horizontal padding keeps all readouts cleanly framed inside the steering wheel opening.
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 72px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(speedKmh)).padStart(3, '0'), w * 0.50, 96);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 18px system-ui, -apple-system, sans-serif';
    ctx.fillText('KM/H', w * 0.50, 144);

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 44px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(gear < 0 ? 'R' : String(gear), w - 62, 100);

    ctx.textAlign = 'left';
    ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = headlightsOn ? '#34d399' : '#334155';
    ctx.fillText('LTS', 64, 78);
    ctx.fillStyle = absActive ? '#fbbf24' : '#334155';
    ctx.fillText('ABS', 64, 108);
    ctx.fillStyle = tcsActive ? '#fbbf24' : '#334155';
    ctx.fillText('TCS', 64, 138);

    this.dashTexture.needsUpdate = true;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private trackEnvMat<T extends THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>(mat: T): T {
    this.materials.push(mat);
    this.envMaterials.push(mat);
    return mat;
  }

  dispose(): void {
    this.porscheGauges?.dispose();
    this.porscheGauges = null;
    this.glbVehicle?.dispose();
    this.glbVehicle = null;
    this.headlightTargets.length = 0;
    this.headlightCones.length = 0;
    this.dashTexture.dispose();
    for (const tex of this.textures) {
      tex.dispose();
    }
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
    this.textures.length = 0;
    this.geometries.length = 0;
    this.materials.length = 0;
    this.root.clear();
  }
}

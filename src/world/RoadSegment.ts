import * as THREE from 'three';
import type { SharedForestAssets } from '../environment/TreeManager.ts';
import type { ForestPlacementData } from '../environment/ForestGenerator.ts';
import type { RoadSegmentBuildData } from './RoadGenerator.ts';

export interface SharedRoadAssets {
  asphaltMat: THREE.MeshStandardMaterial;
  shoulderMat: THREE.MeshLambertMaterial;
  terrainMat: THREE.MeshLambertMaterial;
  mountainTerrainMat: THREE.MeshLambertMaterial;
  edgeLineMat: THREE.MeshLambertMaterial;
  centerDashMat: THREE.MeshLambertMaterial;
  guardrailMat: THREE.MeshStandardMaterial;
  guardrailPostGeo: THREE.BoxGeometry;
  guardrailPostMat: THREE.MeshLambertMaterial;
  guardrailReflectorGeo: THREE.BoxGeometry;
  guardrailReflectorMat: THREE.MeshBasicMaterial;
  delineatorGeo: THREE.BoxGeometry;
  delineatorLeftMat: THREE.MeshLambertMaterial;
  delineatorRightMat: THREE.MeshLambertMaterial;
  chevronGeo: THREE.PlaneGeometry;
  chevronMat: THREE.MeshBasicMaterial;
  dispose(): void;
}

/**
 * Reusable pooled container for a single 200 m endless highway + forest segment.
 */
export class RoadSegment {
  readonly group = new THREE.Group();
  segmentIndex = Number.NaN;

  private readonly asphaltMesh: THREE.Mesh;
  private readonly shoulderMesh: THREE.Mesh;
  private readonly terrainMesh: THREE.Mesh;
  private readonly edgeLineMesh: THREE.Mesh;
  private readonly centerDashMesh: THREE.Mesh;
  private readonly guardrailMesh: THREE.Mesh;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly dynamicObjects: THREE.Object3D[] = [];
  private readonly pineInstances: Array<{ mesh: THREE.InstancedMesh; nearGeo: THREE.BufferGeometry }> = [];
  private isFarLod = false;
  private readonly emptyGeo = new THREE.BufferGeometry();

  private readonly roadAssets: SharedRoadAssets;
  private readonly forestAssets: SharedForestAssets;

  constructor(roadAssets: SharedRoadAssets, forestAssets: SharedForestAssets) {
    this.roadAssets = roadAssets;
    this.forestAssets = forestAssets;

    this.asphaltMesh = new THREE.Mesh(this.emptyGeo, roadAssets.asphaltMat);
    this.shoulderMesh = new THREE.Mesh(this.emptyGeo, roadAssets.shoulderMat);
    this.terrainMesh = new THREE.Mesh(this.emptyGeo, roadAssets.terrainMat);
    this.edgeLineMesh = new THREE.Mesh(this.emptyGeo, roadAssets.edgeLineMat);
    this.centerDashMesh = new THREE.Mesh(this.emptyGeo, roadAssets.centerDashMat);
    this.guardrailMesh = new THREE.Mesh(this.emptyGeo, roadAssets.guardrailMat);
    this.guardrailMesh.visible = false;

    this.asphaltMesh.receiveShadow = true;
    this.shoulderMesh.receiveShadow = true;
    this.terrainMesh.receiveShadow = true;
    this.edgeLineMesh.receiveShadow = true;
    this.centerDashMesh.receiveShadow = true;
    this.guardrailMesh.receiveShadow = true;

    this.group.add(
      this.terrainMesh,
      this.shoulderMesh,
      this.asphaltMesh,
      this.edgeLineMesh,
      this.centerDashMesh,
      this.guardrailMesh,
    );
  }

  populate(
    roadData: RoadSegmentBuildData,
    forestData: ForestPlacementData,
    localOrigin: { x: number; y: number; z: number },
    isMountain = false,
  ): void {
    this.clear();
    this.segmentIndex = roadData.segmentIndex;
    this.group.position.set(localOrigin.x, localOrigin.y, localOrigin.z);
    this.group.visible = true;

    this.asphaltMesh.geometry = this.trackGeo(roadData.asphaltGeometry);
    this.shoulderMesh.geometry = this.trackGeo(roadData.shoulderGeometry);
    this.terrainMesh.material = isMountain
      ? this.roadAssets.mountainTerrainMat
      : this.roadAssets.terrainMat;
    this.terrainMesh.geometry = this.trackGeo(roadData.terrainGeometry);
    this.edgeLineMesh.geometry = this.trackGeo(roadData.edgeLineGeometry);
    this.centerDashMesh.geometry = this.trackGeo(roadData.centerDashGeometry);

    if (roadData.guardrailGeometry) {
      this.guardrailMesh.geometry = this.trackGeo(roadData.guardrailGeometry);
      this.guardrailMesh.visible = true;
    } else {
      this.guardrailMesh.geometry = this.emptyGeo;
      this.guardrailMesh.visible = false;
    }

    this.addInstanced(
      this.roadAssets.guardrailPostGeo,
      this.roadAssets.guardrailPostMat,
      roadData.guardrailPostMatrices,
    );
    this.addInstanced(
      this.roadAssets.guardrailReflectorGeo,
      this.roadAssets.guardrailReflectorMat,
      roadData.guardrailReflectorMatrices,
    );
    this.addInstanced(
      this.roadAssets.delineatorGeo,
      this.roadAssets.delineatorLeftMat,
      roadData.delineatorLeftMatrices,
    );
    this.addInstanced(
      this.roadAssets.delineatorGeo,
      this.roadAssets.delineatorRightMat,
      roadData.delineatorRightMatrices,
    );
    this.addInstanced(
      this.roadAssets.chevronGeo,
      this.roadAssets.chevronMat,
      roadData.chevronMatrices,
    );

    this.addInstanced(
      this.forestAssets.pineAGeometry,
      this.forestAssets.treeMaterial,
      forestData.pineAMatrices,
      forestData.pineAColors,
      true,
      true,
    );
    this.addInstanced(
      this.forestAssets.pineBGeometry,
      this.forestAssets.treeMaterial,
      forestData.pineBMatrices,
      forestData.pineBColors,
      true,
      true,
    );
    this.addInstanced(
      this.forestAssets.pineCGeometry,
      this.forestAssets.treeMaterial,
      forestData.pineCMatrices,
      forestData.pineCColors,
      true,
      true,
    );
    this.addInstanced(
      this.forestAssets.pineDGeometry,
      this.forestAssets.treeMaterial,
      forestData.pineDMatrices,
      forestData.pineDColors,
      true,
      true,
    );
    this.addInstanced(
      this.forestAssets.bushGeometry,
      this.forestAssets.bushMaterial,
      forestData.bushMatrices,
    );
    this.addInstanced(
      this.forestAssets.rockGeometry,
      this.forestAssets.rockMaterial,
      forestData.rockMatrices,
    );
  }

  /** Swaps pine meshes to simplified silhouettes on far segments (>200 m away) to cut GPU tris. */
  setFarLod(far: boolean): void {
    if (this.isFarLod === far) return;
    this.isFarLod = far;
    for (const p of this.pineInstances) {
      p.mesh.geometry = far ? this.forestAssets.pineFarGeometry : p.nearGeo;
      p.mesh.castShadow = !far;
    }
  }

  translateBy(dx: number, dy: number, dz: number): void {
    this.group.position.x += dx;
    this.group.position.y += dy;
    this.group.position.z += dz;
  }

  clear(): void {
    this.group.visible = false;
    this.segmentIndex = Number.NaN;

    this.asphaltMesh.geometry = this.emptyGeo;
    this.shoulderMesh.geometry = this.emptyGeo;
    this.terrainMesh.geometry = this.emptyGeo;
    this.edgeLineMesh.geometry = this.emptyGeo;
    this.centerDashMesh.geometry = this.emptyGeo;
    this.guardrailMesh.geometry = this.emptyGeo;
    this.guardrailMesh.visible = false;

    for (const obj of this.dynamicObjects) {
      this.group.remove(obj);
      if (obj instanceof THREE.InstancedMesh) {
        obj.dispose();
      }
    }
    this.dynamicObjects.length = 0;
    this.pineInstances.length = 0;
    this.isFarLod = false;

    for (const geo of this.ownedGeometries) {
      geo.dispose();
    }
    this.ownedGeometries.length = 0;
  }

  dispose(): void {
    this.clear();
    this.emptyGeo.dispose();
    this.group.clear();
  }

  private addInstanced(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    matrices: THREE.Matrix4[],
    colors?: THREE.Color[],
    castShadow = false,
    isPine = false,
  ): void {
    if (matrices.length === 0) {
      return;
    }
    const inst = new THREE.InstancedMesh(geometry, material, matrices.length);
    inst.castShadow = castShadow;
    for (let i = 0; i < matrices.length; i += 1) {
      inst.setMatrixAt(i, matrices[i]!);
      if (colors && colors[i]) {
        inst.setColorAt(i, colors[i]!);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) {
      inst.instanceColor.needsUpdate = true;
    }
    // Compute exact bounding sphere across ALL instances (not just base geometry at local 0,0,0)
    // so whole 200 m batches of trees never frustum-pop out of view while still on screen!
    inst.computeBoundingSphere();
    this.group.add(inst);
    this.dynamicObjects.push(inst);
    if (isPine) {
      this.pineInstances.push({ mesh: inst, nearGeo: geometry });
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.ownedGeometries.push(geo);
    return geo;
  }
}

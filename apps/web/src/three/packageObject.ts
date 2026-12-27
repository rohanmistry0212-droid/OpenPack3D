import { getSubstrate, type Material } from "@openpack3d/document";
import {
  foldState,
  panelMesh,
  type FoldingBuild,
  type MeshData,
  type StructureBuild,
  type SurfacePartRole,
} from "@openpack3d/geometry";
import * as THREE from "three";
import type { SurfaceMaps } from "../render/surfaceMaps";
import { addStudioShading, creaseTexture, type StudioUniforms } from "./evenLight";

export const MM = 0.001; // scene units are metres; geometry is millimetres

function toGeometry(m: MeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normals, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(m.uvs, 2));
  if (m.uvsInside) g.setAttribute("uv1", new THREE.BufferAttribute(m.uvsInside, 2));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  for (const gr of m.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.computeBoundingSphere();
  return g;
}

/** Highest anisotropic filtering the GPU offers (set by the viewer once WebGL is up). */
let maxAnisotropy = 8;
export const setMaxAnisotropy = (n: number) => {
  maxAnisotropy = Math.max(1, Math.min(16, n));
};

function canvasTexture(
  canvas: HTMLCanvasElement,
  color: boolean,
  channel = 0,
  anisotropy = maxAnisotropy,
): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.channel = channel;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Applies printed maps to a physical material. Replaces (and disposes) previous textures. */
function applyMaps(
  mat: THREE.MeshPhysicalMaterial,
  maps: SurfaceMaps | null,
  channel: number,
  gloss: boolean,
) {
  const old = [mat.map, mat.roughnessMap, mat.metalnessMap, mat.bumpMap, mat.iridescenceMap];
  if (!maps) {
    mat.map = mat.roughnessMap = mat.metalnessMap = mat.bumpMap = mat.iridescenceMap = null;
    mat.iridescence = 0;
  } else {
    mat.map = canvasTexture(maps.color, true, channel);
    if (maps.rm) {
      const rm = canvasTexture(maps.rm, false, channel);
      mat.roughnessMap = rm;
      mat.metalnessMap = rm;
      mat.roughness = 1;
      mat.metalness = 1;
    } else {
      mat.roughnessMap = mat.metalnessMap = null;
      mat.roughness = maps.roughness;
      mat.metalness = maps.metalness;
    }
    if (maps.bump) {
      mat.bumpMap = canvasTexture(maps.bump, false, channel);
      mat.bumpScale = 1.2;
    } else mat.bumpMap = null;
    if (maps.holo) {
      mat.iridescenceMap = canvasTexture(maps.holo, false, channel);
      mat.iridescence = 1;
      mat.iridescenceIOR = 1.8;
      mat.iridescenceThicknessRange = [100, 800];
    } else {
      mat.iridescenceMap = null;
      mat.iridescence = 0;
    }
    mat.color.set("#ffffff");
  }
  mat.clearcoat = gloss ? 0.5 : 0;
  mat.clearcoatRoughness = 0.15;
  mat.needsUpdate = true;
  for (const t of old)
    if (
      t &&
      ![mat.map, mat.roughnessMap, mat.metalnessMap, mat.bumpMap, mat.iridescenceMap].includes(t)
    )
      t.dispose();
}

function roleMaterial(role: SurfacePartRole, material: Material): THREE.Material {
  const sub = getSubstrate(material.substrate);
  switch (role) {
    case "cap":
      return new THREE.MeshPhysicalMaterial({
        color: "#26262b",
        roughness: 0.45,
        metalness: 0,
        clearcoat: 0.3,
      });
    case "metal":
      return new THREE.MeshPhysicalMaterial({ color: "#d3d6da", roughness: 0.3, metalness: 1 });
    case "glass":
      return new THREE.MeshPhysicalMaterial({
        color: sub.transmission ? sub.color : "#ffffff",
        roughness: 0.04,
        metalness: 0,
        transmission: sub.transmission ?? 0.95,
        thickness: 3 * MM * 1000,
        ior: 1.5,
        transparent: true,
        side: THREE.DoubleSide,
      });
    case "plastic":
    case "film":
    default:
      return new THREE.MeshPhysicalMaterial({
        color: material.baseColor ?? sub.color,
        roughness: sub.roughness,
        metalness: sub.metalness,
        transmission: sub.transmission ?? 0,
        transparent: !!sub.transmission,
        side: THREE.DoubleSide,
      });
  }
}

export interface PackageObject {
  root: THREE.Group;
  build: StructureBuild;
  setFold(t: number): void;
  setMaps(outside: SurfaceMaps | null, inside: SurfaceMaps | null): void;
  setMaterial(material: Material): void;
  /** Matches the print materials to the even studio light (see `evenLight.ts`). */
  setEvenLight(on: boolean): void;
  /** Bounds of the closed pack in metres (for camera framing). */
  closedSize(): THREE.Vector3;
  dispose(): void;
}

export function createPackageObject(build: StructureBuild, material: Material): PackageObject {
  const root = new THREE.Group();
  root.name = "OpenPack3D";
  const model = new THREE.Group();
  model.name = build.structureId;
  model.scale.setScalar(MM);
  root.add(model);

  const outsideMat = new THREE.MeshPhysicalMaterial({
    name: "print-outside",
    side: THREE.FrontSide,
  });
  const insideMat = new THREE.MeshPhysicalMaterial({ name: "print-inside", side: THREE.FrontSide });
  const studio: StudioUniforms = {
    uStudio: { value: 0 },
    uCreases: {
      value: creaseTexture(
        build.artboard,
        build.kind === "folding" ? build.panels.map((p) => p.polygon) : [],
      ),
    },
    uRound: { value: build.kind === "surface" ? 1 : 0 },
  };
  addStudioShading(outsideMat, studio);
  addStudioShading(insideMat, studio);
  const edgeMat = new THREE.MeshStandardMaterial({
    name: "board-edge",
    side: THREE.DoubleSide,
    roughness: 0.95,
    // Where a cut edge butts against a neighbouring panel (wall tops under a lid, the glue seam)
    // the raw edge and the printed face share a plane. Bias the edge back in depth so the print
    // always wins that tie instead of the two flickering as the camera moves.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 2,
  });
  const roleMats = new Map<string, THREE.Material>();
  const meshes = new Map<string, THREE.Mesh>();
  let currentMaterial = material;
  let lastOutside: SurfaceMaps | null = null;
  let lastInside: SurfaceMaps | null = null;

  const applyBase = () => {
    const sub = getSubstrate(currentMaterial.substrate);
    const base = currentMaterial.baseColor ?? sub.color;
    if (!lastOutside) {
      outsideMat.color.set(base);
      outsideMat.roughness = sub.roughness;
      outsideMat.metalness = sub.metalness;
    }
    if (!lastInside) {
      insideMat.color.set(base);
      insideMat.roughness = sub.roughness;
      insideMat.metalness = sub.metalness;
    }
    edgeMat.color.set(sub.edgeColor);
  };

  if (build.kind === "folding") {
    for (const panel of build.panels) {
      const mesh = new THREE.Mesh(toGeometry(panelMesh(build, panel)), [
        outsideMat,
        insideMat,
        edgeMat,
      ]);
      mesh.name = panel.id;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      model.add(mesh);
      meshes.set(panel.id, mesh);
    }
  } else {
    for (const part of build.parts) {
      let mat: THREE.Material;
      if (part.role === "print") mat = outsideMat;
      else {
        mat = roleMats.get(part.role) ?? roleMaterial(part.role, material);
        roleMats.set(part.role, mat);
      }
      const mesh = new THREE.Mesh(toGeometry(part.mesh), mat);
      mesh.name = part.id;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      model.add(mesh);
      meshes.set(part.id, mesh);
    }
    outsideMat.side = THREE.DoubleSide;
  }
  applyBase();

  const closed = build.kind === "folding" ? foldState(build as FoldingBuild, 1) : null;
  root.updateMatrixWorld(true);
  const surfaceBox = build.kind === "surface" ? new THREE.Box3().setFromObject(model) : null;

  const api: PackageObject = {
    root,
    build,
    setFold(t) {
      if (build.kind !== "folding") return;
      const st = foldState(build, t);
      for (const [id, mesh] of meshes) {
        mesh.matrix.fromArray(st.matrices.get(id)!);
        mesh.matrixWorldNeedsUpdate = true;
      }
      // Rest on the ground plane (y = 0).
      model.position.y = -st.min[1] * MM;
    },
    setMaps(outside, inside) {
      lastOutside = outside;
      lastInside = inside;
      const gloss = currentMaterial.coating === "gloss";
      applyMaps(outsideMat, outside, 0, gloss);
      applyMaps(insideMat, inside, 1, gloss);
      applyBase();
    },
    setMaterial(m) {
      currentMaterial = m;
      for (const [role, mat] of roleMats) {
        const next = roleMaterial(role as SurfacePartRole, m);
        for (const mesh of meshes.values()) if (mesh.material === mat) mesh.material = next;
        mat.dispose();
        roleMats.set(role, next);
      }
      applyBase();
      const gloss = m.coating === "gloss";
      outsideMat.clearcoat = insideMat.clearcoat = gloss ? 0.5 : 0;
      outsideMat.needsUpdate = insideMat.needsUpdate = true;
    },
    setEvenLight(on) {
      studio.uStudio.value = on ? 1 : 0;
    },
    closedSize() {
      if (closed)
        return new THREE.Vector3(
          closed.max[0] - closed.min[0],
          closed.max[1] - closed.min[1],
          closed.max[2] - closed.min[2],
        ).multiplyScalar(MM);
      return surfaceBox!.getSize(new THREE.Vector3());
    },
    dispose() {
      studio.uCreases.value.dispose();
      for (const mesh of meshes.values()) mesh.geometry.dispose();
      for (const mat of [outsideMat, insideMat, edgeMat, ...roleMats.values()]) {
        const m = mat as THREE.MeshPhysicalMaterial;
        [m.map, m.roughnessMap, m.metalnessMap, m.bumpMap, m.iridescenceMap].forEach((t) =>
          t?.dispose(),
        );
        mat.dispose();
      }
    },
  };
  if (build.kind === "folding") api.setFold(1);
  else model.position.y = -surfaceBox!.min.y;
  return api;
}

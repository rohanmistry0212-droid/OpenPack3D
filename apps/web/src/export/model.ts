import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";
import { viewerRef } from "../three/Viewer";

/**
 * Builds an export-friendly copy of the package: one mesh per material group, transforms baked
 * into geometry, inside-print UVs moved to channel 0. Works for glTF, USDZ (AR Quick Look) and OBJ.
 */
export function buildExportScene(root: THREE.Object3D): THREE.Scene {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  group.name = root.name || "OpenPack3D";
  scene.add(group);
  root.updateMatrixWorld(true);
  const materialCache = new Map<THREE.Material, THREE.Material>();
  const exportMaterial = (m: THREE.Material, useUv1: boolean) => {
    if (!useUv1) return m;
    let c = materialCache.get(m);
    if (!c) {
      c = m.clone();
      const std = c as THREE.MeshPhysicalMaterial;
      for (const key of [
        "map",
        "roughnessMap",
        "metalnessMap",
        "bumpMap",
        "iridescenceMap",
      ] as const) {
        const t = std[key];
        if (t) {
          const tc = t.clone();
          tc.channel = 0;
          tc.needsUpdate = true;
          std[key] = tc;
        }
      }
      materialCache.set(m, c);
    }
    return c;
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const geom = mesh.geometry;
    const groups = geom.groups.length
      ? geom.groups
      : [
          {
            start: 0,
            count: geom.index ? geom.index.count : geom.getAttribute("position").count,
            materialIndex: 0,
          },
        ];
    for (const gr of groups) {
      const mat = materials[gr.materialIndex ?? 0];
      if (!mat || gr.count === 0) continue;
      const useUv1 =
        (mat as THREE.MeshStandardMaterial).map?.channel === 1 && !!geom.getAttribute("uv1");
      const g = new THREE.BufferGeometry();
      for (const name of ["position", "normal"])
        g.setAttribute(name, geom.getAttribute(name).clone());
      const uv = geom.getAttribute(useUv1 ? "uv1" : "uv");
      if (uv) g.setAttribute("uv", uv.clone());
      if (geom.index) {
        const idx = geom.index.array.slice(gr.start, gr.start + gr.count);
        g.setIndex(new THREE.BufferAttribute(idx, 1));
      }
      g.applyMatrix4(mesh.matrixWorld);
      const part = new THREE.Mesh(g, exportMaterial(mat, useUv1));
      part.name = `${mesh.name}-${mat.name || gr.materialIndex}`;
      group.add(part);
    }
  });
  return scene;
}

function requirePackage() {
  const v = viewerRef.current;
  if (!v) throw new Error("The 3D view is not ready yet.");
  return v.pkg.root;
}

export async function exportGlb(root: THREE.Object3D = requirePackage()): Promise<Blob> {
  const scene = buildExportScene(root);
  const result = await new GLTFExporter().parseAsync(scene, {
    binary: true,
    maxTextureSize: 4096,
    onlyVisible: true,
  });
  return new Blob([result as ArrayBuffer], { type: "model/gltf-binary" });
}

export async function exportUsdz(root: THREE.Object3D = requirePackage()): Promise<Blob> {
  const scene = buildExportScene(root);
  const data = await new USDZExporter().parseAsync(scene, {
    quickLookCompatible: true,
    maxTextureSize: 2048,
  });
  return new Blob([data as unknown as BlobPart], { type: "model/vnd.usdz+zip" });
}

export function exportObj(root: THREE.Object3D = requirePackage()): Blob {
  const scene = buildExportScene(root);
  return new Blob([new OBJExporter().parse(scene)], { type: "text/plain" });
}

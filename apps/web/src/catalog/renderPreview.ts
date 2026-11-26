/**
 * Renders the catalog's 3D previews from the real geometry. One offscreen WebGL context is
 * shared by every card (browsers cap the number of live contexts) and results are cached.
 */
import { defaultSubstrateFor } from "@openpack3d/document";
import { buildStructure, type StructureBuild } from "@openpack3d/geometry";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createPackageObject } from "../three/packageObject";

const SIZE = 640;
const FOV = 22;

/** How far each top closure folds (1 = shut). Hinges not listed fold completely. */
const AJAR: Record<string, Record<string, number>> = {
  "reverse-tuck-end": { top_lid: 0.62, top_tuck: 0.35 },
  "straight-tuck-end": { top_lid: 0.62, top_tuck: 0.35 },
  "snap-lock-bottom": { top_lid: 0.12, top_tuck: 0.1, top_dust_left: 0.5, top_dust_right: 0.5 },
  "shipping-box": {
    top_flap_front: 0.25,
    top_flap_back: 0.1,
    top_flap_left: 0.15,
    top_flap_right: 0.15,
  },
  "reverse-tuck-end-left-glue": { top_lid: 0.62, top_tuck: 0.35 },
  "mailer-box": { lid: 0.35, lid_tuck: 0.4, lid_flap_left: 0.5, lid_flap_right: 0.5 },
  "roll-end-mailer": {
    lid: 0.35,
    lid_tuck: 0.4,
    lid_lock: 0,
    lid_flap_left: 0.5,
    lid_flap_right: 0.5,
  },
};

/** Camera angles (radians). Shallow packs are viewed from higher up. */
const VIEW = { azimuth: 0.5, polar: 1.28 };
const HIGH_VIEW = { azimuth: 0.55, polar: 1.02 };
const HIGH_VIEW_IDS = new Set(["mailer-box", "roll-end-mailer", "tray", "tray-lid", "display-box"]);

/**
 * Returns a copy of the build whose listed hinges stop short of closed. Folding only the top
 * closures partway keeps the bottom of the pack shut, unlike a lower global fold progress.
 */
function ajar(build: StructureBuild): StructureBuild {
  const open = AJAR[build.structureId];
  if (!open || build.kind !== "folding") return build;
  return {
    ...build,
    panels: build.panels.map((p) =>
      p.hinge && p.id in open
        ? { ...p, hinge: { ...p.hinge, angle: p.hinge.angle * open[p.id]! } }
        : p,
    ),
  };
}

let renderer: THREE.WebGLRenderer | null = null;
let environment: THREE.Texture | null = null;

function getRenderer() {
  if (renderer) return renderer;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  r.setSize(SIZE, SIZE, false);
  r.toneMapping = THREE.NeutralToneMapping;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.setClearColor(0x000000, 0);
  r.domElement.addEventListener("webglcontextlost", () => {
    renderer = environment = null;
  });
  const pmrem = new THREE.PMREMGenerator(r);
  environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  renderer = r;
  return r;
}

function render(id: string): string {
  const gl = getRenderer();
  const pkg = createPackageObject(ajar(buildStructure(id)), {
    substrate: defaultSubstrateFor(id),
    coating: "satin",
    baseColor: null,
  });
  const scene = new THREE.Scene();
  scene.environment = environment;
  scene.environmentIntensity = 0.35;
  scene.add(pkg.root);
  pkg.root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(pkg.root);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const radius = sphere.radius;

  // Key light from the front left, so the shadow falls to the right of the pack.
  const key = new THREE.DirectionalLight(0xffffff, 2);
  key.position
    .set(-1.2, 2, 1)
    .multiplyScalar(radius * 2)
    .add(sphere.center);
  key.target.position.copy(sphere.center);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 6;
  key.shadow.bias = -0.0005;
  const cam = key.shadow.camera;
  cam.left = cam.bottom = -radius * 3;
  cam.right = cam.top = radius * 3;
  cam.near = radius / 10;
  cam.far = radius * 12;
  cam.updateProjectionMatrix();
  scene.add(key, key.target, new THREE.HemisphereLight("#ffffff", "#aeb4c0", 0.35));

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 40, radius * 40),
    new THREE.ShadowMaterial({ opacity: 0.16 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = box.min.y - radius / 500;
  ground.receiveShadow = true;
  scene.add(ground);

  const view = HIGH_VIEW_IDS.has(id) ? HIGH_VIEW : VIEW;
  const camera = new THREE.PerspectiveCamera(FOV, 1, radius / 10, radius * 60);
  const distance = (radius / Math.sin(THREE.MathUtils.degToRad(FOV / 2))) * 1.12;
  camera.position.setFromSphericalCoords(distance, view.polar, view.azimuth).add(sphere.center);
  camera.lookAt(sphere.center);

  gl.render(scene, camera);
  const url = gl.domElement.toDataURL("image/png");

  pkg.dispose();
  ground.geometry.dispose();
  ground.material.dispose();
  key.shadow.dispose();
  return url;
}

const cache = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();

/** PNG data URL of a structure at its default size. Renders one at a time to keep the UI smooth. */
export function renderPreview(id: string): Promise<string> {
  let result = cache.get(id);
  if (!result) {
    result = queue
      .then(() => new Promise((resolve) => setTimeout(resolve, 0)))
      .then(() => render(id));
    queue = result.catch(() => cache.delete(id));
    cache.set(id, result);
  }
  return result;
}

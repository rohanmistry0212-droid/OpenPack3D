import type { Material, Scene } from "@openpack3d/document";
import type { StructureBuild } from "@openpack3d/geometry";
import { ContactShadows, Html, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { formatLength, type Units } from "../lib/units";
import type { SurfaceMaps } from "../render/surfaceMaps";
import { createPackageObject, type PackageObject } from "./packageObject";

/** Minimal surface of drei/three-stdlib OrbitControls that we use. */
export interface OrbitControlsImpl {
  target: THREE.Vector3;
  update(): void;
  enabled: boolean;
}

export interface ViewerHandle {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControlsImpl | null;
  pkg: PackageObject;
  /** Moves the camera to spherical angles (radians) around the pack. */
  setView(azimuth: number, polar: number, distance?: number): void;
  /** Disables damping/animation so exports render deterministic frames. */
  setFoldImmediate(t: number): void;
  fit(): { target: THREE.Vector3; distance: number };
}

export const viewerRef: { current: ViewerHandle | null } = { current: null };

export const LIGHTING: Record<
  Scene["lighting"],
  { env: number; key: number; keyColor: string; fill: number; hemi: [string, string, number] }
> = {
  studio: {
    env: 0.9,
    key: 1.6,
    keyColor: "#ffffff",
    fill: 0.5,
    hemi: ["#ffffff", "#d9dde5", 0.35],
  },
  soft: { env: 1.2, key: 0.8, keyColor: "#ffffff", fill: 0.6, hemi: ["#ffffff", "#eef0f4", 0.6] },
  warm: { env: 0.8, key: 1.5, keyColor: "#ffe2bd", fill: 0.35, hemi: ["#fff3e0", "#d8c9b5", 0.4] },
  dramatic: {
    env: 0.35,
    key: 2.6,
    keyColor: "#ffffff",
    fill: 0.08,
    hemi: ["#ffffff", "#20232a", 0.1],
  },
  outdoor: {
    env: 1.0,
    key: 2.2,
    keyColor: "#fff7e8",
    fill: 0.4,
    hemi: ["#cfe6ff", "#b9b2a3", 0.55],
  },
};

function Environment({ intensity }: { intensity: number }) {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    invalidate();
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, invalidate]);
  useEffect(() => {
    scene.environmentIntensity = intensity;
    invalidate();
  }, [scene, intensity, invalidate]);
  return null;
}

function Background({ color, transparent }: { color: string; transparent: boolean }) {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    if (transparent) {
      scene.background = null;
      gl.setClearColor(0x000000, 0);
    } else {
      scene.background = new THREE.Color(color);
      gl.setClearColor(color, 1);
    }
    invalidate();
  }, [gl, scene, color, transparent, invalidate]);
  return null;
}

interface PackageViewProps {
  build: StructureBuild;
  material: Material;
  outsideMaps: SurfaceMaps | null;
  insideMaps: SurfaceMaps | null;
  scene: Scene;
  units: Units;
  onCameraChange?: (cam: Scene["camera"]) => void;
}

function PackageView({
  build,
  material,
  outsideMaps,
  insideMaps,
  scene: s,
  units,
  onCameraChange,
}: PackageViewProps) {
  const { gl, scene, camera, invalidate } = useThree();
  const controls = useRef<OrbitControlsImpl | null>(null);
  const fold = useRef(s.fold);
  const target = useRef(s.fold);
  const pkg = useMemo(() => createPackageObject(build, material), [build]); // eslint-disable-line react-hooks/exhaustive-deps
  const cameraRef = useRef(s.camera);
  cameraRef.current = s.camera;

  useEffect(() => () => pkg.dispose(), [pkg]);
  useEffect(() => {
    pkg.setMaterial(material);
    invalidate();
  }, [pkg, material, invalidate]);
  useEffect(() => {
    pkg.setMaps(outsideMaps, insideMaps);
    invalidate();
    // Large textures upload asynchronously on some GPUs/browsers; re-render once they are resident.
    const timers = [150, 600, 1500].map((ms) => setTimeout(() => invalidate(), ms));
    return () => timers.forEach(clearTimeout);
  }, [pkg, outsideMaps, insideMaps, invalidate]);
  useEffect(() => {
    target.current = s.fold;
    invalidate();
  }, [s.fold, invalidate]);
  useEffect(() => {
    fold.current = target.current;
    pkg.setFold(fold.current);
  }, [pkg]);

  /** Keeps the (un)folding pack in frame: same viewing direction, distance fitted to its bounds. */
  const refit = () => {
    const ctrl = controls.current;
    if (!ctrl) return;
    const box = new THREE.Box3().setFromObject(pkg.root);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const dist =
      (sphere.radius / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2))) *
      1.45 *
      cameraRef.current.distance;
    const dir = cam.position.clone().sub(ctrl.target).normalize();
    ctrl.target.copy(sphere.center);
    cam.position.copy(sphere.center).addScaledVector(dir, dist);
    cam.near = dist / 100;
    cam.far = dist * 100;
    cam.updateProjectionMatrix();
    ctrl.update();
  };

  useFrame(() => {
    const d = target.current - fold.current;
    if (Math.abs(d) > 0.0005) {
      fold.current += d * 0.25;
      pkg.setFold(fold.current);
      refit();
      invalidate();
    } else if (fold.current !== target.current) {
      fold.current = target.current;
      pkg.setFold(fold.current);
      refit();
    }
  });

  const cam = camera as THREE.PerspectiveCamera;
  const fit = () => {
    const size = pkg.closedSize();
    const radius = Math.max(size.length() / 2, 0.01);
    const distance = (radius / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2))) * 1.45;
    const t = new THREE.Vector3(0, size.y / 2, 0);
    return { target: t, distance };
  };

  const setView = (azimuth: number, polar: number, distance?: number) => {
    const { target: t, distance: d } = fit();
    const r = d * (distance ?? cameraRef.current.distance);
    const pos = new THREE.Vector3().setFromSphericalCoords(r, polar, azimuth).add(t);
    cam.position.copy(pos);
    cam.near = r / 100;
    cam.far = r * 100;
    cam.updateProjectionMatrix();
    controls.current?.target.copy(t);
    controls.current?.update();
    cam.lookAt(t);
    invalidate();
  };

  // Re-frame whenever the structure (size) changes.
  useEffect(() => {
    const c = cameraRef.current;
    setView(c.azimuth, c.polar, c.distance);
  }, [pkg]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    viewerRef.current = {
      gl,
      scene,
      camera: cam,
      controls: controls.current,
      pkg,
      setView,
      fit,
      setFoldImmediate(t) {
        target.current = t;
        fold.current = t;
        pkg.setFold(t);
      },
    };
    return () => {
      if (viewerRef.current?.pkg === pkg) viewerRef.current = null;
    };
  });
  useEffect(() => {
    invalidate();
  });

  const L = LIGHTING[s.lighting];
  const size = pkg.closedSize();
  const dimLabel = (mm: number) => formatLength(mm, units);

  return (
    <>
      <Environment intensity={L.env} />
      <hemisphereLight args={[L.hemi[0], L.hemi[1], L.hemi[2]]} />
      <directionalLight
        position={[size.x * 4 + 0.3, size.y * 6 + 0.5, size.z * 4 + 0.4]}
        intensity={L.key}
        color={L.keyColor}
      />
      <directionalLight position={[-0.6, 0.3, -0.4]} intensity={L.fill} />
      <primitive object={pkg.root} />
      {s.shadow && (
        <ContactShadows
          position={[0, 0.0002, 0]}
          scale={Math.max(size.x, size.z, size.y) * 3}
          blur={2.4}
          far={Math.max(size.y, 0.05) * 1.5}
          opacity={0.45}
          resolution={512}
          frames={Math.abs(fold.current - target.current) > 0.001 ? Infinity : 1}
          key={`${build.structureId}:${JSON.stringify(build.params)}:${s.fold}`}
        />
      )}
      {s.showDimensions && build.kind === "folding" && s.fold > 0.98 && (
        <>
          <Html position={[0, -0.004, size.z / 2 + 0.004]} center className="pointer-events-none">
            <span className="rounded bg-brand-600/90 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-white shadow">
              L {dimLabel(size.x * 1000)}
            </span>
          </Html>
          <Html
            position={[size.x / 2 + 0.004, size.y / 2, size.z / 2]}
            center
            className="pointer-events-none"
          >
            <span className="rounded bg-brand-600/90 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-white shadow">
              H {dimLabel(size.y * 1000)}
            </span>
          </Html>
          <Html position={[size.x / 2 + 0.004, -0.004, 0]} center className="pointer-events-none">
            <span className="rounded bg-brand-600/90 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-white shadow">
              W {dimLabel(size.z * 1000)}
            </span>
          </Html>
        </>
      )}
      <OrbitControls
        ref={controls as never}
        makeDefault
        enableDamping
        dampingFactor={0.12}
        minDistance={0.02}
        maxDistance={20}
        onEnd={() => {
          if (!onCameraChange || !controls.current) return;
          const offset = cam.position.clone().sub(controls.current.target);
          const sph = new THREE.Spherical().setFromVector3(offset);
          const { distance } = fit();
          onCameraChange({ azimuth: sph.theta, polar: sph.phi, distance: sph.radius / distance });
        }}
      />
    </>
  );
}

export interface ViewerProps extends PackageViewProps {
  className?: string;
}

export function Viewer({ className, ...props }: ViewerProps) {
  return (
    <div
      className={`relative h-full w-full ${props.scene.transparent ? "checker" : ""} ${className ?? ""}`}
    >
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        camera={{ fov: 32, position: [0.3, 0.25, 0.4], near: 0.001, far: 100 }}
        gl={{
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: true,
          toneMapping: THREE.NeutralToneMapping,
          toneMappingExposure: 1,
        }}
      >
        <Background color={props.scene.background} transparent={props.scene.transparent} />
        <PackageView {...props} />
      </Canvas>
    </div>
  );
}

if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __op3dViewer: typeof viewerRef }).__op3dViewer = viewerRef;
}

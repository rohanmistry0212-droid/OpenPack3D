import type { Material, Scene } from "@openpack3d/document";
import type { StructureBuild } from "@openpack3d/geometry";
import { Html, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { formatLength, type Units } from "../lib/units";
import type { SurfaceMaps } from "../render/surfaceMaps";
import { createEnvironment } from "./evenLight";
import { createGroundShadow } from "./groundShadow";
import { createPackageObject, setMaxAnisotropy, type PackageObject } from "./packageObject";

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
  /** Moves the camera to spherical angles (radians) around the pack, immediately. */
  setView(azimuth: number, polar: number, distance?: number): void;
  /** Same as `setView`, but glides there (used by the view buttons). */
  flyTo(azimuth: number, polar: number, distance?: number): void;
  /** Disables damping/animation so exports render deterministic frames. */
  setFoldImmediate(t: number): void;
  fit(): { target: THREE.Vector3; distance: number };
}

export const viewerRef: { current: ViewerHandle | null } = { current: null };

export const LIGHTING: Record<
  Scene["lighting"],
  {
    /** Same light on every side and true artwork colours; ignores directional lights. */
    even?: boolean;
    env: number;
    key: number;
    keyColor: string;
    fill: number;
    hemi: [string, string, number];
  }
> = {
  studio: {
    even: true,
    env: 0.97,
    key: 0,
    keyColor: "#ffffff",
    fill: 0,
    hemi: ["#fff", "#fff", 0],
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

function Environment({ intensity, even }: { intensity: number; even: boolean }) {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const env = createEnvironment(gl, even ? "even" : "room");
    scene.environment = env.texture;
    gl.toneMapping = even ? THREE.CustomToneMapping : THREE.NeutralToneMapping;
    invalidate();
    return () => {
      scene.environment = null;
      env.dispose();
    };
  }, [gl, scene, even, invalidate]);
  useEffect(() => {
    scene.environmentIntensity = intensity;
    invalidate();
  }, [scene, intensity, invalidate]);
  return null;
}

function Background({ color, transparent }: { color: string; transparent: boolean }) {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    gl.setClearColor(0x000000, 0);
    scene.background = transparent ? null : new THREE.Color(color);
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

  const even = !!LIGHTING[s.lighting].even;
  useEffect(() => {
    pkg.setEvenLight(even);
    invalidate();
  }, [pkg, even, invalidate]);

  const shadow = useMemo(
    () => (s.shadow ? createGroundShadow(pkg.root, pkg.closedSize()) : null),
    [pkg, s.shadow],
  );
  /** Fold position the ground shadow was last rendered for (null = out of date). */
  const shadowFold = useRef<number | null>(null);
  useEffect(() => {
    shadowFold.current = null;
    invalidate();
    return () => shadow?.dispose();
  }, [shadow, invalidate]);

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

  /** Camera flight in progress (spherical coordinates around a target). */
  const flight = useRef<{
    from: { az: number; polar: number; r: number; t: THREE.Vector3 };
    to: { az: number; polar: number; r: number; t: THREE.Vector3 };
    start: number;
    duration: number;
  } | null>(null);

  useFrame((_, rawDt) => {
    // Demand rendering can report a long gap after idling; never jump because of it.
    const dt = Math.min(rawDt, 1 / 30);
    const f = flight.current;
    if (f) {
      const p = Math.min(1, (performance.now() - f.start) / f.duration);
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      const lerp = (a: number, b: number) => a + (b - a) * e;
      const t = f.from.t.clone().lerp(f.to.t, e);
      const r = lerp(f.from.r, f.to.r);
      cam.position
        .setFromSphericalCoords(r, lerp(f.from.polar, f.to.polar), lerp(f.from.az, f.to.az))
        .add(t);
      cam.near = r / 100;
      cam.far = r * 100;
      cam.updateProjectionMatrix();
      controls.current?.target.copy(t);
      controls.current?.update();
      cam.lookAt(t);
      if (p >= 1) flight.current = null;
      invalidate();
    }
    const d = target.current - fold.current;
    if (Math.abs(d) > 0.0005) {
      // Exponential ease towards the target: the same speed at 30, 60 or 120 fps.
      fold.current += d * (1 - Math.exp(-dt * 11));
      pkg.setFold(fold.current);
      refit();
      invalidate();
    } else if (fold.current !== target.current) {
      fold.current = target.current;
      pkg.setFold(fold.current);
      refit();
    }
    if (shadow && shadowFold.current !== fold.current) {
      shadow.update(gl, scene);
      shadowFold.current = fold.current;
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

  const flyTo = (azimuth: number, polar: number, distance?: number) => {
    const ctrl = controls.current;
    if (!ctrl) return setView(azimuth, polar, distance);
    const { target: t, distance: d } = fit();
    const from = new THREE.Spherical().setFromVector3(cam.position.clone().sub(ctrl.target));
    // Take the short way round.
    let az = azimuth;
    while (az - from.theta > Math.PI) az -= Math.PI * 2;
    while (az - from.theta < -Math.PI) az += Math.PI * 2;
    const to = { az, polar, r: d * (distance ?? cameraRef.current.distance), t };
    const turn = Math.abs(az - from.theta) + Math.abs(polar - from.phi);
    flight.current = {
      from: { az: from.theta, polar: from.phi, r: from.radius, t: ctrl.target.clone() },
      to,
      start: performance.now(),
      duration: 380 + Math.min(1, turn / Math.PI) * 420,
    };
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
      flyTo,
      fit,
      setFoldImmediate(t) {
        target.current = t;
        fold.current = t;
        pkg.setFold(t);
        if (shadow && shadowFold.current !== t) {
          shadow.update(gl, scene);
          shadowFold.current = t;
        }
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
      <Environment intensity={L.env} even={even} />
      {!even && (
        <>
          <hemisphereLight args={[L.hemi[0], L.hemi[1], L.hemi[2]]} />
          <directionalLight
            position={[size.x * 4 + 0.3, size.y * 6 + 0.5, size.z * 4 + 0.4]}
            intensity={L.key}
            color={L.keyColor}
          />
          <directionalLight position={[-0.6, 0.3, -0.4]} intensity={L.fill} />
        </>
      )}
      <primitive object={pkg.root} />
      {shadow && <primitive object={shadow.object} />}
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
        onStart={() => {
          // The user grabbed the view: stop any flight right where it is.
          flight.current = null;
        }}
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
  // Fade the canvas in once WebGL is up, instead of flashing an empty frame.
  const [ready, setReady] = useState(false);
  return (
    <div
      className={`relative h-full w-full ${props.scene.transparent ? "checker" : ""} ${className ?? ""}`}
    >
      <Canvas
        onCreated={({ gl }) => {
          setMaxAnisotropy(gl.capabilities.getMaxAnisotropy());
          requestAnimationFrame(() => setReady(true));
        }}
        style={{ opacity: ready ? 1 : 0, transition: "opacity 400ms var(--ease-out)" }}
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

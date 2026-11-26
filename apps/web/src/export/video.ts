import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  getFirstEncodableVideoCodec,
  type VideoCodec,
} from "mediabunny";
import * as THREE from "three";
import { viewerRef } from "../three/Viewer";

export type VideoAnimation = "turntable" | "fold" | "fold-turntable";

export interface VideoExportOptions {
  width: number;
  height: number;
  fps: 24 | 30 | 60;
  seconds: number;
  animation: VideoAnimation;
  format: "mp4" | "webm";
  transparent?: boolean;
  /** Fold state to restore (and to hold during turntables). */
  restoreFold?: number;
  onProgress?: (p: number) => void;
  signal?: AbortSignal;
}

const ease = (t: number) => 0.5 - Math.cos(Math.PI * Math.min(1, Math.max(0, t))) / 2;

export function videoSupported(): boolean {
  return typeof VideoEncoder !== "undefined";
}

/**
 * Renders an animation frame by frame (deterministic, independent of real time) and encodes it
 * in the browser with WebCodecs. No server, no upload.
 */
export async function exportVideo(opts: VideoExportOptions): Promise<Blob> {
  const v = viewerRef.current;
  if (!v) throw new Error("The 3D view is not ready yet.");
  if (!videoSupported())
    throw new Error(
      "Video export needs a browser with WebCodecs (Chrome, Edge, Safari 17+, Firefox 130+).",
    );
  const width = Math.min(3840, Math.round(opts.width / 2) * 2);
  const height = Math.min(2160, Math.round(opts.height / 2) * 2);
  const candidates: VideoCodec[] =
    opts.format === "mp4" ? ["avc", "hevc", "av1"] : ["vp9", "vp8", "av1"];
  const codec = await getFirstEncodableVideoCodec(candidates, { width, height });
  if (!codec)
    throw new Error(
      `Your browser cannot encode ${opts.format.toUpperCase()} at ${width}×${height}. Try a smaller size or the other format.`,
    );

  const { gl, scene, camera, controls } = v;
  const prevSize = gl.getSize(new THREE.Vector2());
  const prevRatio = gl.getPixelRatio();
  const prevAspect = camera.aspect;
  const prevPos = camera.position.clone();
  const prevTarget = controls?.target.clone();
  const prevBg = scene.background;
  const startFold = opts.restoreFold ?? 1;
  const target = controls?.target.clone() ?? new THREE.Vector3();
  const offset = camera.position.clone().sub(target);
  const sph = new THREE.Spherical().setFromVector3(offset);

  const output = new Output({
    format:
      opts.format === "mp4"
        ? new Mp4OutputFormat({ fastStart: "in-memory" })
        : new WebMOutputFormat(),
    target: new BufferTarget(),
  });
  const source = new CanvasSource(gl.domElement, {
    codec,
    bitrate: Math.round(width * height * opts.fps * 0.12),
    keyFrameInterval: 2,
  });
  output.addVideoTrack(source, { frameRate: opts.fps });
  await output.start();

  const frames = Math.round(opts.seconds * opts.fps);
  const folding = v.pkg.build.kind === "folding";
  try {
    if (controls) controls.enabled = false;
    gl.setPixelRatio(1);
    gl.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (opts.transparent) scene.background = null;
    for (let i = 0; i < frames; i++) {
      if (opts.signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      const p = frames <= 1 ? 1 : i / (frames - 1);
      let az = sph.theta;
      let fold = startFold;
      if (opts.animation === "turntable") az = sph.theta + p * Math.PI * 2;
      else if (opts.animation === "fold") {
        fold = folding ? ease(p < 0.15 ? 0 : p > 0.85 ? 1 : (p - 0.15) / 0.7) : 1;
        az = sph.theta + Math.sin(p * Math.PI) * 0.35;
      } else {
        fold = folding ? ease(Math.min(1, p / 0.45)) : 1;
        az = sph.theta + ease(Math.max(0, (p - 0.45) / 0.55)) * Math.PI * 2;
      }
      v.setFoldImmediate(fold);
      camera.position.setFromSphericalCoords(sph.radius, sph.phi, az).add(target);
      camera.lookAt(target);
      gl.render(scene, camera);
      await source.add(i / opts.fps, 1 / opts.fps);
      opts.onProgress?.((i + 1) / frames);
    }
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => undefined);
    throw err;
  } finally {
    if (controls) controls.enabled = true;
    gl.setPixelRatio(prevRatio);
    gl.setSize(prevSize.x, prevSize.y, false);
    camera.aspect = prevAspect;
    camera.position.copy(prevPos);
    if (prevTarget && controls) controls.target.copy(prevTarget);
    camera.updateProjectionMatrix();
    scene.background = prevBg;
    v.setFoldImmediate(startFold);
    gl.render(scene, camera);
  }
  const buffer = (output.target as BufferTarget).buffer;
  if (!buffer) throw new Error("Video encoding produced no data.");
  return new Blob([buffer], { type: opts.format === "mp4" ? "video/mp4" : "video/webm" });
}

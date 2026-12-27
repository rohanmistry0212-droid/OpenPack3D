/**
 * Soft contact shadow under a pack: its height above the ground is rendered from below, blurred
 * and shown on a plane. Updated on request (when the pack folds or changes), so orbiting costs
 * nothing and exports, which render outside the React frame loop, can refresh it too.
 */
import * as THREE from "three";
import { HorizontalBlurShader } from "three/examples/jsm/shaders/HorizontalBlurShader.js";
import { VerticalBlurShader } from "three/examples/jsm/shaders/VerticalBlurShader.js";

const RESOLUTION = 512;

export interface GroundShadow {
  object: THREE.Object3D;
  /** Re-renders the shadow for the pack's current shape. */
  update(gl: THREE.WebGLRenderer, scene: THREE.Scene): void;
  dispose(): void;
}

export function createGroundShadow(pack: THREE.Object3D, closedSize: THREE.Vector3): GroundShadow {
  const target = new THREE.WebGLRenderTarget(RESOLUTION, RESOLUTION);
  const scratch = new THREE.WebGLRenderTarget(RESOLUTION, RESOLUTION, { depthBuffer: false });
  const longest = Math.max(closedSize.x, closedSize.y, closedSize.z);

  const planeMat = new THREE.MeshBasicMaterial({
    map: target.texture,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new THREE.PlaneGeometry(1, 1);
  const plane = new THREE.Mesh(quad, planeMat);
  plane.name = "ground-shadow";
  plane.rotation.x = -Math.PI / 2;

  // Looks straight up; "up" is chosen so the image lines up with the plane's UVs after a flip.
  const camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1);
  camera.up.set(0, 0, -1);

  const depthMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    blending: THREE.NoBlending,
    vertexShader:
      "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    // Darkest where the pack touches the ground.
    fragmentShader: "void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - gl_FragCoord.z); }",
  });
  const blur = (
    shader: THREE.ShaderMaterialParameters & { uniforms: Record<string, THREE.IUniform> },
  ) =>
    new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(shader.uniforms),
      vertexShader: shader.vertexShader,
      fragmentShader: shader.fragmentShader,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
  const blurH = blur(HorizontalBlurShader);
  const blurV = blur(VerticalBlurShader);
  const blurQuad = new THREE.Mesh(quad, blurH);
  const blurScene = new THREE.Scene().add(blurQuad);
  const blurCam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, -1, 1);

  return {
    object: plane,
    update(gl, scene) {
      pack.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(pack);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const span = Math.max(longest * 3, Math.max(size.x, size.z) * 1.4);
      // Just below the pack: level with it, the bottom panel would be clipped away.
      const y = box.min.y - longest * 0.003;
      plane.position.set(center.x, y, center.z);
      plane.scale.set(span, span, 1);
      camera.left = camera.bottom = -span / 2;
      camera.right = camera.top = span / 2;
      camera.far = Math.max(closedSize.y, 0.05) * 1.5;
      camera.position.set(center.x, y, center.z);
      camera.lookAt(center.x, y + 1, center.z);
      camera.updateProjectionMatrix();

      const prev = {
        target: gl.getRenderTarget(),
        background: scene.background,
        override: scene.overrideMaterial,
        color: gl.getClearColor(new THREE.Color()),
        alpha: gl.getClearAlpha(),
        visible: plane.visible,
      };
      // An opaque clear would tint the whole plane (a visible square on the ground).
      gl.setClearColor(0x000000, 0);
      scene.background = null;
      scene.overrideMaterial = depthMat;
      plane.visible = false;
      gl.setRenderTarget(target);
      gl.clear();
      gl.render(scene, camera);
      scene.overrideMaterial = prev.override;
      scene.background = prev.background;
      plane.visible = prev.visible;
      for (const amount of [2.4, 0.96]) {
        blurQuad.material = blurH;
        blurH.uniforms.tDiffuse!.value = target.texture;
        blurH.uniforms.h!.value = amount / 256;
        gl.setRenderTarget(scratch);
        gl.render(blurScene, blurCam);
        blurQuad.material = blurV;
        blurV.uniforms.tDiffuse!.value = scratch.texture;
        blurV.uniforms.v!.value = amount / 256;
        gl.setRenderTarget(target);
        gl.render(blurScene, blurCam);
      }
      gl.setRenderTarget(prev.target);
      gl.setClearColor(prev.color, prev.alpha);
    },
    dispose() {
      for (const d of [target, scratch, quad, planeMat, depthMat, blurH, blurV]) d.dispose();
    },
  };
}

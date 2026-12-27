/**
 * "Studio" light: every side of a pack gets the same light, so artwork keeps its own colour
 * all the way round instead of one side turning grey and another washing out.
 *
 * Directional lights cannot do that (they always favour the faces turned towards them), so this
 * is purely image-based: a surround of equal average brightness in every direction. It carries a
 * fine pattern of softboxes, which paper averages away but foil and gloss still reflect.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** Builds the reflection/ambient map for a light set-up. Dispose the target when done. */
export function createEnvironment(
  gl: THREE.WebGLRenderer,
  kind: "even" | "room",
): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(gl);
  try {
    if (kind === "room") {
      const room = new RoomEnvironment();
      const target = pmrem.fromScene(room, 0.04);
      room.dispose();
      return target;
    }
    const geometry = new THREE.SphereGeometry(10, 64, 32);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      // The pattern is the same towards ±x, ±y and ±z and averages to 1 over every hemisphere.
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 w = cos(d * 9.42477796);
          gl_FragColor = vec4(vec3(1.0 + 0.4 * (w.x * w.y + w.y * w.z + w.z * w.x)), 1.0);
        }`,
    });
    const surround = new THREE.Scene();
    surround.add(new THREE.Mesh(geometry, material));
    const target = pmrem.fromScene(surround, 0.02);
    geometry.dispose();
    material.dispose();
    return target;
  } finally {
    pmrem.dispose();
  }
}

/**
 * Tone mapping for the even light. Same idea as Khronos Neutral (remove the ~4 % surface
 * reflection so darks stay dark), but it only rolls off highlights above 0.94: Neutral starts at
 * 0.76, which turns white artwork light grey. Installed as three's CustomToneMapping.
 */
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  "vec3 CustomToneMapping( vec3 color ) { return color; }",
  /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  const float start = 0.94;
  color *= toneMappingExposure;
  float x = min( color.r, min( color.g, color.b ) );
  color -= min( x, 0.04 );
  float peak = max( color.r, max( color.g, color.b ) );
  if ( peak < start ) return color;
  float d = 1.0 - start;
  return color * ( 1.0 - d * d / ( peak + d - start ) ) / peak;
}`,
);

/** Shared by the print materials of one pack. */
export interface StudioUniforms {
  /** 1 while the even light is on (never in between); 0 leaves the material exactly as three.js shades it. */
  uStudio: { value: number };
  /** Fine lines along folds and cuts (white = none). */
  uCreases: { value: THREE.Texture };
  /** 1 for curved packs, which need some falloff towards their outline to read as round. */
  uRound: { value: number };
}

/**
 * Keeps shape readable under the even light without shading whole faces:
 *  - print shows its own colour at every angle (no grey sheen on dark side panels),
 *  - emboss/deboss is lit relative to the face it is pressed into, so flat areas are untouched,
 *  - folds get a fine crease line, curved packs a soft falloff that is equal left and right.
 */
export function addStudioShading(mat: THREE.MeshPhysicalMaterial, uniforms: StudioUniforms) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSheetUv;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvSheetUv = uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform float uStudio;
uniform float uRound;
uniform sampler2D uCreases;
varying vec2 vSheetUv;`,
      )
      .replace(
        "#include <lights_fragment_end>",
        /* glsl */ `
// Ink, paper and varnish: only the softboxes that stand out from the surround show as highlights.
// The even part of the reflection would lie over the print as a grey veil that grows with angle.
if ( uStudio > 0.0 ) {
  radiance = mix( max( radiance - 1.0, 0.0 ), radiance, metalnessFactor );
  #ifdef USE_CLEARCOAT
    clearcoatRadiance = max( clearcoatRadiance - 1.0, 0.0 );
  #endif
}
#include <lights_fragment_end>`,
      )
      .replace(
        "#include <aomap_fragment>",
        /* glsl */ `#include <aomap_fragment>
if ( uStudio > 0.0 ) {
  float form = texture2D( uCreases, vSheetUv ).r;
  #ifdef USE_BUMPMAP
    form *= clamp( 1.0 + 2.5 * dot( normal - nonPerturbedNormal, normalize( vec3( -0.5, 0.8, 0.3 ) ) ), 0.4, 1.6 );
  #endif
  float facing = saturate( dot( nonPerturbedNormal, geometryViewDir ) );
  form *= 1.0 - uRound * 0.5 * pow( 1.0 - facing, 2.0 );
  // The print's own colour, independent of angle. The tone mapping takes the 0.04 off again.
  reflectedLight.indirectDiffuse = material.diffuseContribution * form;
  reflectedLight.indirectSpecular += 0.04 * ( 1.0 - metalnessFactor );
}`,
      )
      .replace(
        "outgoingLight * ( 1.0 - material.clearcoat * Fcc )",
        "outgoingLight * ( 1.0 - ( 1.0 - uStudio ) * material.clearcoat * Fcc )",
      );
  };
  mat.customProgramCacheKey = () => "studio-print";
}

/** Draws the sheet's fold and cut lines for `uCreases`. */
export function creaseTexture(
  artboard: { width: number; height: number },
  panels: { x: number; y: number }[][],
): THREE.CanvasTexture {
  const longest = Math.max(artboard.width, artboard.height);
  const scale = 2048 / longest;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(artboard.width * scale));
  canvas.height = Math.max(1, Math.round(artboard.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.width / artboard.width, canvas.height / artboard.height);
  ctx.lineJoin = "round";
  // One path for the whole sheet: lines shared by two panels are not drawn twice as dark.
  ctx.beginPath();
  for (const poly of panels) {
    poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  }
  const line = Math.max(0.5, longest * 0.0018);
  for (const [width, alpha] of [
    [line * 2.6, 0.07],
    [line, 0.17],
  ] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = `rgba(0,0,0,${alpha})`;
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

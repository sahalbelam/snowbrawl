// Frost Yard: bright winter day, mountains, pines, falling snow.
import * as THREE from "three";
import { rng } from "../../../shared/weapons";
import { INK, ModelBuilder, iceTex, outlineMaterial, snowTex, stoneTex, toon, woodTex } from "../toon";
import type { Theme, ThemeCtx, ThemeScene } from "../theme";

const SUN_DIR = new THREE.Vector3(0.52, 0.78, 0.34).normalize();
const HORIZON = "#d3eaff";

function buildSky(disposables: { dispose(): void }[]): THREE.Mesh {
  const g = new THREE.SphereGeometry(400, 48, 32);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: SUN_DIR }, uH: { value: new THREE.Color(HORIZON) }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }`,
    fragmentShader: `
      uniform vec3 uSun, uH; uniform float uTime; varying vec3 vD;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ return noise(p)*0.55 + noise(p*2.1+3.7)*0.28 + noise(p*4.3+9.1)*0.17; }
      void main(){
        vec3 d = normalize(vD); float h = max(d.y, 0.0);
        vec3 c = mix(uH, vec3(0.20,0.50,0.92), smoothstep(0.0, 0.55, h));
        c = mix(c, vec3(0.055,0.24,0.68), smoothstep(0.45, 1.0, h));
        vec2 q = d.xz / (h + 0.22) * 1.5 + uTime * 0.006;
        float n = fbm(q), k = smoothstep(0.02, 0.18, h);
        c = mix(c, vec3(0.80,0.90,1.0), smoothstep(0.545, 0.565, n) * k * 0.75);
        c = mix(c, vec3(1.0), smoothstep(0.605, 0.625, n) * k * 0.9);
        float s = dot(d, uSun);
        c += vec3(1.0,0.85,0.55) * (pow(max(s,0.0), 60.0) * 0.35);
        c = mix(c, vec3(1.0,0.97,0.86), smoothstep(0.9983, 0.9987, s));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  disposables.push(g, m);
  return mesh;
}

function buildScenery(disposables: { dispose(): void }[], half: number): THREE.Group {
  const root = new THREE.Group(), r = rng(42);
  // Mountains: faceted cones, two light tones, snow caps. Colours already contain the haze.
  const p: number[] = [], c: number[] = [], haze = new THREE.Color("#b9d9fb"), col = new THREE.Color(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let ring = 0; ring < 2; ring++) {
    const N = ring ? 22 : 17;
    for (let i = 0; i < N; i++) {
      const a = ((i + r() * 0.5) / N) * Math.PI * 2, R = ring ? 300 : 190, cx = Math.cos(a) * R, cz = Math.sin(a) * R;
      const h = (ring ? 95 : 48) * (0.65 + r() * 0.6), w = h * (0.85 + r() * 0.45), S = 8, L = 4;
      const v: THREE.Vector3[][] = [];
      for (let l = 0; l <= L; l++) {
        v.push([]);
        for (let s = 0; s < S; s++) {
          const t = l / L, rad = w * (1 - t) * (0.8 + r() * 0.4), an = (s / S) * Math.PI * 2;
          v[l].push(new THREE.Vector3(cx + Math.cos(an) * rad, h * t - 4 + (l === 0 || l === L ? 0 : (r() - 0.5) * h * 0.13), cz + Math.sin(an) * rad));
        }
      }
      for (let l = 0; l < L; l++) for (let s = 0; s < S; s++) {
        const s2 = (s + 1) % S;
        for (const t of [[v[l][s], v[l + 1][s], v[l][s2]], [v[l][s2], v[l + 1][s], v[l + 1][s2]]]) {
          const n = e1.subVectors(t[1], t[0]).cross(e2.subVectors(t[2], t[0])).normalize();
          const lit = n.dot(SUN_DIR) > 0.12, cap = l >= 2 || (l === 1 && r() < 0.45);
          col.set(cap ? (lit ? "#ffffff" : "#a9c4f0") : lit ? "#7f9bd6" : "#5a74b8").lerp(haze, ring ? 0.6 : 0.34);
          for (const q of t) { p.push(q.x, q.y, q.z); c.push(col.r, col.g, col.b); }
        }
      }
    }
  }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); mg.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  const mm = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  root.add(new THREE.Mesh(mg, mm));
  // Snow plain beyond the walls
  const og = new THREE.RingGeometry(half + 3, 330, 64, 1).rotateX(-Math.PI / 2).translate(0, -0.1, 0), om = new THREE.MeshBasicMaterial({ color: "#e6f1ff" });
  root.add(new THREE.Mesh(og, om));
  // Pines
  const b = new ModelBuilder();
  b.add(new THREE.CylinderGeometry(0.35, 0.45, 2, 8), "#7a4a33", 0, 1, 0);
  for (let i = 0; i < 4; i++) {
    const R = 2.5 - i * 0.55;
    b.add(new THREE.ConeGeometry(R, 2.6, 9), i % 2 ? "#2f8f86" : "#277a78", 0, 2.6 + i * 1.65, 0, 0, i * 0.5, 0);
    b.add(new THREE.ConeGeometry(R * 0.62, 1.35, 9), "#f4faff", 0, 3.3 + i * 1.65, 0, 0, i * 0.5, 0, false);
  }
  const pine = b.build(), pm = toon({ vertexColors: true }), ph = outlineMaterial(INK, 0.7), N = 210;
  const im = new THREE.InstancedMesh(pine.solid, pm, N), io = new THREE.InstancedMesh(pine.hull!, ph, N), mt = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < N; i++) {
    let x = 0, z = 0;
    do { x = (r() - 0.5) * (half * 2 + 98); z = (r() - 0.5) * (half * 2 + 98); } while (Math.max(Math.abs(x), Math.abs(z)) < half + 5);
    const k = 0.8 + r() * 0.9;
    mt.compose(e1.set(x, -0.2, z), q.setFromAxisAngle(up, r() * 6), s.set(k, k * (0.9 + r() * 0.35), k));
    im.setMatrixAt(i, mt); io.setMatrixAt(i, mt);
  }
  root.add(im, io);
  // A few cabins with lit windows between the trees, the rest of the village
  const cb = new ModelBuilder();
  cb.add(new THREE.BoxGeometry(8, 3.4, 6), "#8a4f3d", 0, 1.7, 0);
  for (const k of [-1, 1]) {
    cb.add(new THREE.BoxGeometry(9.2, 0.5, 4.6), "#f4faff", 0, 4.6, k * 1.75, k * 0.62, 0, 0);
    cb.add(new THREE.BoxGeometry(1.2, 1.1, 6.1), "#ffd98a", k * 2.4, 1.9, 0, 0, 0, 0, false);
  }
  cb.add(new THREE.BoxGeometry(7.6, 1.9, 3), "#74402f", 0, 4, 0, 0, 0, 0, false);
  cb.add(new THREE.BoxGeometry(1.5, 2.3, 6.1), "#4a2a24", 0, 1.15, 0, 0, 0, 0, false);
  cb.add(new THREE.BoxGeometry(0.9, 2.4, 0.9), "#7f86b8", 2.6, 5.4, 0.9);
  const cab = cb.build(), spots = [[-0.35, 1, 0.2], [0.3, 1, -0.3], [1, -0.45, 1.9], [1, 0.3, 1.3], [-0.2, -1, 0.1], [0.5, -1, -0.2], [-1, 0.5, 1.4], [-1, -0.2, 1.8]];
  const cm = new THREE.InstancedMesh(cab.solid, pm, spots.length), co = new THREE.InstancedMesh(cab.hull!, ph, spots.length);
  spots.forEach(([x, z, a], i) => {
    const d = half + 17 + (i % 3) * 7;
    mt.compose(e1.set(x * d, -0.1, z * d), q.setFromAxisAngle(up, a), s.setScalar(1.35));
    cm.setMatrixAt(i, mt); co.setMatrixAt(i, mt);
  });
  root.add(cm, co);
  disposables.push(mg, mm, og, om, pine.solid, pine.hull!, pm, ph, im, io, cab.solid, cab.hull!, cm, co);
  return root;
}

function build(ctx: ThemeCtx): ThemeScene {
  const root = new THREE.Group(), { own } = ctx, junk: { dispose(): void }[] = [];
  const sky = buildSky(junk);
  root.add(sky, buildScenery(junk, ctx.map.half));
  junk.forEach(own);
  // Snowfall wraps around the camera; flakes under roofs are hidden.
  const N = 4000, r = rng(77), pos = new Float32Array(N * 3), rnd = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = r() * 44; pos[i * 3 + 1] = r() * 26; pos[i * 3 + 2] = r() * 44; rnd[i] = r(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aR", new THREE.BufferAttribute(rnd, 1));
  const snowU: Record<string, THREE.IUniform> = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uScale: { value: 800 }, uRoof: { value: ctx.roof() }, uHalf: { value: ctx.map.half } };
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: snowU,
    vertexShader: `attribute float aR; uniform float uTime, uScale; uniform vec3 uCam; uniform sampler2D uRoof; uniform float uHalf; varying float vA;
      void main(){
        vec3 box = vec3(44.0, 26.0, 44.0);
        vec3 p = position + vec3(sin(uTime*0.7+aR*40.0)*0.5 + uTime*0.7, -uTime*(1.3+aR*1.1), cos(uTime*0.6+aR*70.0)*0.5);
        p = uCam + mod(p - uCam, box) - box*0.5; 
        vec4 mv = viewMatrix * vec4(p,1.0); float d = -mv.z;
        vA = smoothstep(0.6,2.0,d) * (1.0 - smoothstep(14.0,21.0,length(p-uCam)));
        if (p.y < 0.02 || (max(abs(p.x), abs(p.z)) < uHalf && p.y < texture2D(uRoof, p.xz / (2.0*uHalf) + 0.5).r)) vA = 0.0;
        gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uScale * (0.028 + 0.03*aR) / d, 1.0, 26.0);
      }`,
    fragmentShader: `varying float vA; void main(){ float r = length(gl_PointCoord-0.5); if (r > 0.5 || vA < 0.01) discard; gl_FragColor = vec4(1.0,1.0,1.0, vA*0.9*smoothstep(0.5,0.4,r)); }`,
  });
  const snow = new THREE.Points(g, m);
  snow.frustumCulled = false; snow.renderOrder = 5;
  root.add(snow);
  own(g); own(m);
  return {
    root,
    quality(q) { snow.geometry.setDrawRange(0, q === "low" ? 900 : q === "medium" ? 2200 : 4000); },
    update(_dt, time, cam, pointScale) {
      sky.position.copy(cam);
      (sky.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
      snowU.uTime.value = time % 1000; (snowU.uCam.value as THREE.Vector3).copy(cam); snowU.uScale.value = pointScale;
    },
  };
}

export const frostTheme: Theme = {
  light: { dir: SUN_DIR, color: "#fff4e2", intensity: 2.0, sky: "#d3e6ff", ground: "#a9b8f0", hemi: 1.45 },
  fog: { color: HORIZON, near: 45, far: 260 }, foot: "#8d9ad6", dust: "#ffffff", snowCaps: true, gun: { sun: 2.0, hemi: 1.55 },
  surfaces: {
    snow: { tex: snowTex, metres: 12 }, stone: { tex: stoneTex, metres: 4 }, wood: { tex: woodTex, metres: 3 },
    ice: { tex: iceTex, metres: 5, emissive: "#3fb4e6", emissiveIntensity: 0.12 }, metal: { tex: null, metres: 2, color: "#8fa0d0" },
  },
  build,
};

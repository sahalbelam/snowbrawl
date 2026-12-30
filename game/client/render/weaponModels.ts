// The four guns, built from primitives. Local frame: -Z is forward, origin at the grip.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { ModelBuilder, type BuiltModel } from "./toon";

const rb = (w: number, h: number, d: number, r = 0.012) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const cyl = (r: number, l: number, r2 = r, seg = 16) => new THREE.CylinderGeometry(r2, r, l, seg).rotateX(-Math.PI / 2) as THREE.BufferGeometry; // along -Z, r2 = front

export interface WeaponModel {
  body: BuiltModel;
  mag: BuiltModel; // moves on reload
  magPos: THREE.Vector3;
  muzzle: THREE.Vector3;
  sightY: number; // height of the sight line above the origin
  aimZ: number; // extra distance while aiming
}

function rifle(): WeaponModel {
  const b = new ModelBuilder(), white = "#f2f6ff", navy = "#2d3b73", blue = "#4d7dff", orange = "#ff8f3a";
  b.add(rb(0.075, 0.1, 0.34), white, 0, 0.05, -0.06)
    .add(rb(0.083, 0.035, 0.24), navy, 0, 0.012, -0.1)
    .add(rb(0.06, 0.07, 0.24, 0.015), blue, 0, 0.05, -0.34)
    .add(cyl(0.017, 0.22), navy, 0, 0.055, -0.56)
    .add(cyl(0.029, 0.08), orange, 0, 0.055, -0.66)
    .add(rb(0.05, 0.05, 0.16), navy, 0, 0.04, 0.17)
    .add(rb(0.06, 0.13, 0.06, 0.018), white, 0, 0.015, 0.27)
    .add(rb(0.045, 0.13, 0.055, 0.018), navy, 0, -0.06, 0.05, 0.3)
    .add(rb(0.03, 0.022, 0.26, 0.006), navy, 0, 0.112, -0.1)
    .add(rb(0.05, 0.012, 0.05, 0.004), navy, 0, 0.13, -0.02)
    .add(rb(0.008, 0.045, 0.05, 0.003), navy, -0.024, 0.155, -0.02).add(rb(0.008, 0.045, 0.05, 0.003), navy, 0.024, 0.155, -0.02)
    .add(rb(0.056, 0.008, 0.05, 0.003), orange, 0, 0.181, -0.02)
    .add(rb(0.02, 0.04, 0.02, 0.005), orange, 0, 0.1, -0.44)
    .glow(rb(0.079, 0.022, 0.1, 0.006), "#5ff0ff", 0, 0.062, -0.1).glow(rb(0.064, 0.012, 0.14, 0.004), "#5ff0ff", 0, 0.062, -0.35);
  const m = new ModelBuilder();
  m.add(rb(0.05, 0.15, 0.075, 0.014), orange, 0, -0.06, 0, 0.16).add(rb(0.054, 0.02, 0.08, 0.006), navy, 0, -0.13, -0.012, 0.16);
  return { body: b.build(), mag: m.build(), magPos: new THREE.Vector3(0, -0.01, -0.12), muzzle: new THREE.Vector3(0, 0.055, -0.71), sightY: 0.156, aimZ: 0.05 };
}
function shotgun(): WeaponModel {
  const b = new ModelBuilder(), red = "#f0484f", dark = "#3a2c4e", wood = "#e9a35c", cream = "#fff0d8";
  b.add(rb(0.1, 0.12, 0.26, 0.02), red, 0, 0.04, -0.05)
    .add(rb(0.106, 0.03, 0.2), cream, 0, 0.055, -0.06)
    .add(cyl(0.036, 0.5), dark, -0.034, 0.065, -0.42).add(cyl(0.036, 0.5), dark, 0.034, 0.065, -0.42)
    .add(rb(0.155, 0.09, 0.045, 0.02), red, 0, 0.065, -0.64)
    .add(rb(0.125, 0.075, 0.2, 0.03), wood, 0, 0.01, -0.36)
    .add(rb(0.129, 0.02, 0.02, 0.006), dark, 0, 0.01, -0.31).add(rb(0.129, 0.02, 0.02, 0.006), dark, 0, 0.01, -0.36).add(rb(0.129, 0.02, 0.02, 0.006), dark, 0, 0.01, -0.41)
    .add(rb(0.065, 0.09, 0.24, 0.025), wood, 0, 0.0, 0.19, 0.18).add(rb(0.07, 0.14, 0.035, 0.014), red, 0, -0.03, 0.31, 0.1)
    .add(rb(0.05, 0.12, 0.055, 0.02), wood, 0, -0.06, 0.06, 0.35)
    .add(new THREE.SphereGeometry(0.016, 12, 8), "#ffd84a", 0, 0.125, -0.64);
  const m = new ModelBuilder();
  for (let i = 0; i < 3; i++) m.add(cyl(0.017, 0.06, 0.017, 10), i % 2 ? "#ffd84a" : "#ff6b6b", 0.068, 0.02, 0.05 - i * 0.045, Math.PI / 2);
  return { body: b.build(), mag: m.build(), magPos: new THREE.Vector3(0, 0.02, -0.06), muzzle: new THREE.Vector3(0, 0.065, -0.68), sightY: 0.142, aimZ: 0.02 };
}
function sniper(): WeaponModel {
  const b = new ModelBuilder(), teal = "#1f9aa8", dark = "#26345f", white = "#eefaff", ice = "#a4ecff";
  b.add(rb(0.07, 0.09, 0.38, 0.016), teal, 0, 0.04, -0.05)
    .add(rb(0.078, 0.03, 0.3), white, 0, 0.005, -0.06)
    .add(cyl(0.022, 0.62, 0.016), ice, 0, 0.055, -0.54)
    .add(cyl(0.036, 0.045, 0.03, 6), white, 0, 0.055, -0.3).add(cyl(0.032, 0.035, 0.028, 6), white, 0, 0.055, -0.46).add(cyl(0.028, 0.03, 0.024, 6), white, 0, 0.055, -0.6)
    .add(cyl(0.034, 0.1, 0.027, 6), dark, 0, 0.055, -0.86)
    .add(rb(0.055, 0.1, 0.26, 0.022), teal, 0, 0.01, 0.24).add(rb(0.06, 0.13, 0.03, 0.012), dark, 0, 0, 0.38)
    .add(rb(0.045, 0.12, 0.05, 0.018), dark, 0, -0.06, 0.08, 0.3)
    .add(cyl(0.03, 0.22), dark, 0, 0.145, -0.07).add(cyl(0.032, 0.06, 0.044), dark, 0, 0.145, -0.2).add(cyl(0.04, 0.05, 0.032), dark, 0, 0.145, 0.06)
    .add(rb(0.025, 0.05, 0.03, 0.006), white, 0, 0.1, -0.13).add(rb(0.025, 0.05, 0.03, 0.006), white, 0, 0.1, 0.0)
    .add(cyl(0.009, 0.06), white, 0.055, 0.06, 0.05, 0, Math.PI / 2).add(new THREE.SphereGeometry(0.017, 12, 8), "#ff8f3a", 0.09, 0.06, 0.05)
    .glow(cyl(0.036, 0.006), "#7ff2ff", 0, 0.145, -0.232).glow(rb(0.074, 0.012, 0.18, 0.004), "#7ff2ff", 0, 0.05, -0.06);
  const m = new ModelBuilder();
  m.add(rb(0.05, 0.08, 0.1, 0.014), white, 0, -0.04, 0);
  return { body: b.build(), mag: m.build(), magPos: new THREE.Vector3(0, -0.01, -0.1), muzzle: new THREE.Vector3(0, 0.055, -0.92), sightY: 0.145, aimZ: 0 };
}
function pistol(): WeaponModel {
  const b = new ModelBuilder(), yellow = "#ffc93c", purple = "#6a4bd8", dark = "#33265e";
  b.add(rb(0.062, 0.07, 0.3, 0.02), yellow, 0, 0.065, -0.09)
    .add(rb(0.054, 0.045, 0.24, 0.012), purple, 0, 0.018, -0.07)
    .add(cyl(0.026, 0.05, 0.034), dark, 0, 0.065, -0.265)
    .add(rb(0.05, 0.15, 0.07, 0.02), purple, 0, -0.06, 0.035, 0.22)
    .add(rb(0.012, 0.012, 0.06, 0.004), dark, 0, -0.018, -0.045).add(rb(0.012, 0.04, 0.012, 0.004), dark, 0, 0, -0.075)
    .add(rb(0.014, 0.02, 0.02, 0.004), dark, 0, 0.11, -0.22).add(rb(0.012, 0.02, 0.02, 0.004), dark, -0.018, 0.11, 0.04).add(rb(0.012, 0.02, 0.02, 0.004), dark, 0.018, 0.11, 0.04)
    .glow(rb(0.066, 0.014, 0.02, 0.004), "#ff7ad9", 0, 0.07, -0.03).glow(rb(0.066, 0.014, 0.02, 0.004), "#ff7ad9", 0, 0.07, -0.07).glow(rb(0.066, 0.014, 0.02, 0.004), "#ff7ad9", 0, 0.07, -0.11);
  const m = new ModelBuilder();
  m.add(rb(0.054, 0.03, 0.075, 0.008), dark, 0, 0, 0, 0.22);
  return { body: b.build(), mag: m.build(), magPos: new THREE.Vector3(0, -0.14, 0.055), muzzle: new THREE.Vector3(0, 0.065, -0.3), sightY: 0.119, aimZ: -0.06 };
}

let cache: WeaponModel[] | null = null;
export const weaponModels = () => (cache ??= [rifle(), shotgun(), sniper(), pistol()]);
export const WEAPON_FLASH = ["#ffd45e", "#ff9a4a", "#7feaff", "#ff9fe6"];

// Binary frames: inputs (client -> server) and snapshots (server -> client). Everything else is JSON text.
import type { CharSnap, Cmd, PropSnap, Snapshot } from "./types";
import { PLAYER_FIELDS, newPlayerState, type PlayerState } from "./player";

const CMD_BYTES = 4 + 2 + 1 + 4 + 4 + 8;
export const MSG_CMDS = 1;
export const MSG_SNAPSHOT = 2;
export const MAX_CMDS_PER_MSG = 32;

export function encodeCmds(cmds: Cmd[]): ArrayBuffer {
  const n = Math.min(cmds.length, MAX_CMDS_PER_MSG);
  const buf = new ArrayBuffer(2 + n * CMD_BYTES);
  const d = new DataView(buf);
  d.setUint8(0, MSG_CMDS);
  d.setUint8(1, n);
  let o = 2;
  for (let i = cmds.length - n; i < cmds.length; i++) {
    const c = cmds[i];
    d.setUint32(o, c.seq); d.setUint16(o + 4, c.buttons); d.setUint8(o + 6, c.slot);
    d.setFloat32(o + 7, c.yaw); d.setFloat32(o + 11, c.pitch); d.setFloat64(o + 15, c.viewTick);
    o += CMD_BYTES;
  }
  return buf;
}

/** Returns null for anything malformed (wrong size, NaN...), so the server can drop it. */
export function decodeCmds(data: Uint8Array): Cmd[] | null {
  if (data.byteLength < 2 || data[0] !== MSG_CMDS) return null;
  const n = data[1];
  if (n > MAX_CMDS_PER_MSG || data.byteLength !== 2 + n * CMD_BYTES) return null;
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: Cmd[] = [];
  let o = 2;
  for (let i = 0; i < n; i++) {
    const c: Cmd = {
      seq: d.getUint32(o), buttons: d.getUint16(o + 4), slot: d.getUint8(o + 6),
      yaw: d.getFloat32(o + 7), pitch: d.getFloat32(o + 11), viewTick: d.getFloat64(o + 15),
    };
    if (!Number.isFinite(c.yaw) || !Number.isFinite(c.pitch) || !Number.isFinite(c.viewTick)) return null;
    c.pitch = Math.max(-1.56, Math.min(1.56, c.pitch));
    out.push(c);
    o += CMD_BYTES;
  }
  return out;
}

const HEAD_BYTES = 1 + 4 + 4 + 1;
const SELF_BYTES = PLAYER_FIELDS.length * 8;
const CHAR_BYTES = 2 + 1 + 1 + 1 + 1 + 12 + 4 + 2;
const PROP_BYTES = 2 + 1 + 12 + 8 + 6;

/** The part that is identical for every client in the room: encode once per snapshot. */
export function encodeShared(chars: CharSnap[], props: PropSnap[]): Uint8Array {
  const buf = new Uint8Array(4 + chars.length * CHAR_BYTES + props.length * PROP_BYTES);
  const d = new DataView(buf.buffer);
  d.setUint16(0, chars.length); d.setUint16(2, props.length);
  let o = 4;
  for (const c of chars) {
    d.setUint16(o, c.id); d.setUint8(o + 2, c.kind); d.setUint8(o + 3, c.flags); d.setUint8(o + 4, c.weapon);
    d.setUint8(o + 5, Math.max(0, Math.min(255, Math.ceil(c.hp * 255))));
    d.setFloat32(o + 6, c.x); d.setFloat32(o + 10, c.y); d.setFloat32(o + 14, c.z);
    d.setFloat32(o + 18, c.yaw); d.setInt16(o + 22, Math.round(c.pitch * 10000));
    o += CHAR_BYTES;
  }
  for (const p of props) {
    d.setUint16(o, p.id); d.setUint8(o + 2, p.kind);
    d.setFloat32(o + 3, p.x); d.setFloat32(o + 7, p.y); d.setFloat32(o + 11, p.z);
    d.setInt16(o + 15, Math.round(p.q.x * 32767)); d.setInt16(o + 17, Math.round(p.q.y * 32767));
    d.setInt16(o + 19, Math.round(p.q.z * 32767)); d.setInt16(o + 21, Math.round(p.q.w * 32767));
    const cv = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * 200)));
    d.setInt16(o + 23, cv(p.vx)); d.setInt16(o + 25, cv(p.vy)); d.setInt16(o + 27, cv(p.vz));
    o += PROP_BYTES;
  }
  return buf;
}

export function encodeSnapshot(tick: number, ack: number, self: PlayerState | null, shared: Uint8Array): Uint8Array {
  const out = new Uint8Array(HEAD_BYTES + (self ? SELF_BYTES : 0) + shared.byteLength);
  const d = new DataView(out.buffer);
  d.setUint8(0, MSG_SNAPSHOT); d.setUint32(1, tick); d.setUint32(5, ack); d.setUint8(9, self ? 1 : 0);
  let o = HEAD_BYTES;
  if (self) for (const f of PLAYER_FIELDS) { d.setFloat64(o, self[f]); o += 8; }
  out.set(shared, o);
  return out;
}

export function decodeSnapshot(buf: ArrayBuffer): Snapshot | null {
  const d = new DataView(buf);
  if (d.getUint8(0) !== MSG_SNAPSHOT) return null;
  const s: Snapshot = { tick: d.getUint32(1), ack: d.getUint32(5), self: null, chars: [], props: [] };
  let o = HEAD_BYTES;
  if (d.getUint8(9)) {
    s.self = newPlayerState();
    for (const f of PLAYER_FIELDS) { s.self[f] = d.getFloat64(o); o += 8; }
  }
  const nc = d.getUint16(o), np = d.getUint16(o + 2);
  o += 4;
  for (let i = 0; i < nc; i++, o += CHAR_BYTES)
    s.chars.push({
      id: d.getUint16(o), kind: d.getUint8(o + 2), flags: d.getUint8(o + 3), weapon: d.getUint8(o + 4), hp: d.getUint8(o + 5) / 255,
      x: d.getFloat32(o + 6), y: d.getFloat32(o + 10), z: d.getFloat32(o + 14), yaw: d.getFloat32(o + 18), pitch: d.getInt16(o + 22) / 10000,
    });
  for (let i = 0; i < np; i++, o += PROP_BYTES)
    s.props.push({
      id: d.getUint16(o), kind: d.getUint8(o + 2), x: d.getFloat32(o + 3), y: d.getFloat32(o + 7), z: d.getFloat32(o + 11),
      q: { x: d.getInt16(o + 15) / 32767, y: d.getInt16(o + 17) / 32767, z: d.getInt16(o + 19) / 32767, w: d.getInt16(o + 21) / 32767 },
      vx: d.getInt16(o + 23) / 200, vy: d.getInt16(o + 25) / 200, vz: d.getInt16(o + 27) / 200,
    });
  return s;
}

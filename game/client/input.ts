// Keyboard and raw mouse. View angles live here and change the moment the mouse moves; buttons are
// handed to the simulation one step at a time so that no press is ever lost.
import { Btn } from "../shared/types";
import { WEAPONS } from "../shared/weapons";

const KEYS: Record<string, number> = {
  KeyW: Btn.Fwd, ArrowUp: Btn.Fwd, KeyS: Btn.Back, ArrowDown: Btn.Back, KeyA: Btn.Left, ArrowLeft: Btn.Left, KeyD: Btn.Right, ArrowRight: Btn.Right,
  Space: Btn.Jump, ShiftLeft: Btn.Sprint, ShiftRight: Btn.Sprint, KeyR: Btn.Reload, KeyG: Btn.Grenade,
  Mouse0: Btn.Fire, Mouse2: Btn.Aim, Mouse1: Btn.Grenade,
};
const RAD_PER_COUNT = 0.00122; // 0.07 degrees at sensitivity 1
const MAX_PITCH = 1.55;
const SPIKE = 700; // counts in one event: a known browser glitch, not a hand

export interface InputHandlers {
  lockChange(locked: boolean): void;
  scores(show: boolean): void;
  chat(): void;
  fireClick(): void; // a click while playing, also used to cycle spectator targets
}

export class Input {
  yaw = 0; pitch = 0;
  sensitivity = 1;
  zoom = 1; // sensitivity multiplier while aiming
  weapon = 0; // kept in sync with the predicted state
  locked = false;
  lookDx = 0; lookDy = 0; // rad since the last takeLook()
  private down = new Set<string>();
  private queue: { bit: number; on: boolean }[] = [];
  private reported = 0;
  private slot = 0;
  private lastWeapon = 1;
  private recover = 0;
  private wheelAt = 0;
  private wantLock = 0;
  private readonly off: (() => void)[] = [];

  constructor(private readonly el: HTMLElement, private readonly h: InputHandlers, private readonly debug: boolean) {
    const on = <E extends Event>(t: EventTarget, n: string, f: (e: E) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(n, f as EventListener, o);
      this.off.push(() => t.removeEventListener(n, f as EventListener, o));
    };
    on<KeyboardEvent>(document, "keydown", (e) => this.key(e, true));
    on<KeyboardEvent>(document, "keyup", (e) => this.key(e, false));
    on<MouseEvent>(document, "mousedown", (e) => this.mouse(e, true));
    on<MouseEvent>(document, "mouseup", (e) => this.mouse(e, false));
    on<MouseEvent>(document, "mousemove", (e) => { if (this.locked) this.look(e.movementX, e.movementY); });
    on<WheelEvent>(document, "wheel", (e) => {
      if (!this.active) return;
      e.preventDefault();
      if (e.timeStamp - this.wheelAt < 90 || !e.deltaY) return;
      this.wheelAt = e.timeStamp;
      this.select((this.weapon + (e.deltaY > 0 ? 1 : WEAPONS.length - 1)) % WEAPONS.length);
    }, { passive: false });
    on<MouseEvent>(document, "contextmenu", (e) => { if (this.active || e.target === this.el || this.el.contains(e.target as Node)) e.preventDefault(); });
    on(document, "pointerlockchange", () => {
      this.locked = !!document.pointerLockElement && this.el.contains(document.pointerLockElement);
      if (this.locked) this.wantLock = 0; else this.clear();
      this.h.lockChange(this.locked);
    });
    on(window, "blur", () => this.clear());
  }
  /** Is input going to the game right now? */
  get active() { return this.locked || this.debug; }

  /** Must start from a user gesture. Chrome refuses for about a second after Esc, so keep trying briefly. */
  requestLock() { this.wantLock = 5; void this.tryLock(true); }
  releaseLock() { this.wantLock = 0; if (document.pointerLockElement) document.exitPointerLock(); }
  private async tryLock(raw: boolean): Promise<void> {
    if (this.locked || this.wantLock <= 0) return;
    this.wantLock--;
    try {
      const f = this.el.requestPointerLock as (o?: { unadjustedMovement: boolean }) => Promise<void> | undefined;
      await f.call(this.el, raw ? { unadjustedMovement: true } : undefined);
    } catch (e) {
      if (raw && (e as DOMException)?.name === "NotSupportedError") return this.tryLock(false); // no raw input on this platform
      setTimeout(() => void this.tryLock(raw), 400);
    }
  }

  clear() { this.down.clear(); this.queue = []; this.reported = 0; this.slot = 0; this.h.scores(false); }
  look(mx: number, my: number) {
    if (Math.abs(mx) > SPIKE || Math.abs(my) > SPIKE) return;
    const k = RAD_PER_COUNT * this.sensitivity * this.zoom, dy = -my * k;
    this.yaw -= mx * k;
    if (Math.abs(this.yaw) > 1000) this.yaw %= Math.PI * 2;
    if (dy < 0) this.recover = Math.max(0, this.recover + dy); // pulling down by hand uses up the recovery
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch + dy));
    this.lookDx -= mx * k; this.lookDy += dy;
  }
  takeLook() { const r = { x: this.lookDx, y: this.lookDy }; this.lookDx = this.lookDy = 0; return r; }

  /** Recoil lifts the real aim; a bit more than half of it settles back. */
  kick(w: number, aiming: boolean) {
    const k = WEAPONS[w].kick * (aiming ? 0.7 : 1), before = this.pitch;
    this.pitch = Math.min(MAX_PITCH, this.pitch + k);
    this.yaw += (Math.random() - 0.5) * k * 0.7;
    this.recover += (this.pitch - before) * 0.6;
  }
  settle(dt: number) {
    const r = this.recover * (1 - Math.exp(-dt * 7));
    this.recover -= r;
    this.pitch = Math.max(-MAX_PITCH, this.pitch - r);
  }

  select(w: number) { if (w === this.weapon) return; this.lastWeapon = this.weapon; this.weapon = w; this.slot = w + 1; }
  /** Follow the simulation unless a switch is still waiting to be sent. */
  syncWeapon(w: number) { if (!this.slot) this.weapon = w; }

  /** Buttons for ONE simulation step. Every press and every release is visible for at least one step. */
  step(): { buttons: number; slot: number } {
    let changed = 0;
    this.queue = this.queue.filter((e) => {
      if (changed & e.bit) return true; // already changed in this step: next one
      changed |= e.bit;
      this.reported = e.on ? this.reported | e.bit : this.reported & ~e.bit;
      return false;
    });
    const slot = this.slot;
    this.slot = 0;
    return { buttons: this.reported, slot };
  }
  /** Press or release programmatically (also used by automated tests). */
  set(code: string, on: boolean) {
    const bit = KEYS[code];
    if (!bit || this.down.has(code) === on) return;
    const others = [...this.down].some((c) => c !== code && KEYS[c] === bit);
    if (on) this.down.add(code); else this.down.delete(code);
    if (!others) this.queue.push({ bit, on });
  }

  private typing(e: Event) { const t = e.target as HTMLElement | null; return !!t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName); }
  private key(e: KeyboardEvent, on: boolean) {
    if (!on) { this.set(e.code, false); if (e.code === "Tab") this.h.scores(false); }
    if (!this.active || this.typing(e)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) { if (on) return; }
    if (e.code in KEYS || e.code === "Tab" || e.code === "Slash" || e.code === "Quote") e.preventDefault();
    if (!on || e.repeat) return;
    if (/^Digit[1-4]$/.test(e.code)) this.select(+e.code[5] - 1);
    else if (e.code === "KeyQ") this.select(this.lastWeapon);
    else if (e.code === "Tab") this.h.scores(true);
    else if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "KeyT") { e.preventDefault(); this.clear(); this.h.chat(); }
    else this.set(e.code, true);
  }
  private mouse(e: MouseEvent, on: boolean) {
    const code = "Mouse" + e.button;
    if (!on) this.set(code, false);
    if (!this.active || (!this.locked && e.target instanceof Element && e.target.closest("button,input,select,a,label"))) return;
    if (this.locked) e.preventDefault(); // middle-click scrolling, back/forward buttons
    if (!on) return;
    if (e.button === 0) this.h.fireClick();
    this.set(code, true);
  }
  dispose() { this.releaseLock(); for (const f of this.off) f(); }
}

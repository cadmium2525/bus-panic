// パトカー：手配度が上がると現れて、大通りを通ってバスを追いかけてくる（路地には入らない）
import * as THREE from 'three';
import { MeshBuilder } from '../world/meshBuilder.js';
import { TILE, tileAt, T, isMainType, shortestPath, tileCenter } from '../world/map.js';
import { crossingStopLimit } from './railway.js';

const LEN = 4.8, WID = 1.8;

function buildGeo() {
  const m = new MeshBuilder();
  const L = LEN / 2, W = WID / 2;
  // 日本のパトカー：下が黒、上が白
  m.box(-W, 0.3, -L, W, 0.78, L, '#111316');
  m.box(-W, 0.78, -L, W, 1.0, L, '#f4f4f2');
  m.box(-W + 0.1, 1.0, -L + 0.95, W - 0.1, 1.48, L - 1.25, '#f4f4f2');
  m.box(-W + 0.08, 1.03, -L + 0.97, W - 0.08, 1.42, L - 1.27, '#1e2a33', { top: false });
  // 赤色灯の台
  m.box(-0.62, 1.48, -0.35, 0.62, 1.55, 0.05, '#2a2a2a');
  // 「警察」の帯（ドア）
  m.box(-W - 0.01, 0.82, -0.6, -W, 0.96, 0.9, '#1a3e8a');
  m.box(W, 0.82, -0.6, W + 0.01, 0.96, 0.9, '#1a3e8a');
  m.box(-W + 0.15, 0.6, L - 0.01, -W + 0.45, 0.76, L + 0.02, '#fff6c8');
  m.box(W - 0.45, 0.6, L - 0.01, W - 0.15, 0.76, L + 0.02, '#fff6c8');
  for (const z of [L - 0.8, -L + 0.8]) for (const sx of [-1, 1]) m.box(sx * W - 0.12, 0, z - 0.33, sx * W + 0.12, 0.62, z + 0.33, '#141414');
  return m.build();
}

export class Police {
  constructor(scene) {
    this.group = new THREE.Group();
    this.body = new THREE.Mesh(buildGeo(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.body.castShadow = true;
    this.group.add(this.body);
    // 赤色灯（左右が交互に光る）
    this.lampA = new THREE.MeshBasicMaterial({ color: 0xff2020 });
    this.lampB = new THREE.MeshBasicMaterial({ color: 0x551010 });
    this.lamps = [-0.32, 0.32].map((x, k) => {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.2, 0.34), k ? this.lampB : this.lampA);
      l.position.set(x, 1.65, -0.15);
      this.group.add(l);
      return l;
    });
    // 遠くからでも見える光
    const glowTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.3, 'rgba(255,255,255,0.5)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })();
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff3030, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.glow.scale.set(5, 5, 1);
    this.glow.position.set(0, 1.9, -0.15);
    this.group.add(this.glow);
    this.group.visible = false;
    scene.add(this.group);
    this.state = 'off';
    this.x = 0;
    this.z = 0;
    this.y = 0;
    this.h = 0;
    this.speed = 0;
    this.vx = 0;
    this.vz = 0;
    this.path = null;
    this.replan = 0;
    this.q = new THREE.Quaternion();
    this.w = new THREE.Vector3();
    // バスとの当たり（Bus._collide が車と同じように扱う）
    this.proxy = { solid: false, isPolice: true, reach: 5, circles: [{ x: 0, z: 0, r: 0.95 }, { x: 0, z: 0, r: 0.95 }], x: 0, z: 0, h: 0 };
  }

  get active() {
    return this.state === 'chase';
  }

  start(x, z, h, speed = 12) {
    // 見張りの場所から追いかけはじめるときは、すぐ前の踏切で止まり直さない（_cs を消さない）
    const fromWatch = this.state === 'watch';
    Object.assign(this, { x, z, h, y: 0, speed, state: 'chase', path: null, replan: 0, t: 0, gaveUp: false, waiting: false, arrestBus: null, watchKey: null, pullOut: fromWatch ? 4 : 0 });
    if (!fromWatch) this._cs = null;
    this.group.visible = true;
    this.body.quaternion.identity();
    this.proxy.solid = true;
    this._sync();
  }

  /** 見張り：踏切のそばの路肩に止まって、一時停止しない車を見ている（赤色灯は消したまま） */
  watch(x, z, h, key) {
    Object.assign(this, { x, z, h, y: 0, speed: 0, state: 'watch', watchKey: key, path: null, t: 0, gaveUp: false, waiting: false, arrestBus: null, _cs: null });
    this.group.visible = true;
    this.body.quaternion.identity();
    this.proxy.solid = true;
    this.y = this.groundFn ? Math.max(0, this.groundFn(x, z)) : 0;
    this._sync();
  }

  stop() {
    this.state = 'off';
    this.watchKey = null;
    this.group.visible = false;
    this.proxy.solid = false;
  }

  /** 御用：バスの右横（運転席側）に寄せて止まり、赤色灯を回したまま停車。バスが離れたら消える */
  arrest(bus) {
    if (this.state !== 'chase') return;
    this.state = 'busted';
    this.t = 0;
    this.proxy.solid = false;
    this.arrestBus = bus;
  }

  /** 振り切られた：あきらめて減速し、赤色灯を消して路肩に止まる */
  giveUp() {
    if (this.state !== 'chase') return;
    this.state = 'giveup';
    this.gaveUp = true;
    this.t = 0;
    this.proxy.solid = false;
  }

  /** 追跡を終えたパトカー（御用・あきらめ）の動き。バスから十分離れるか、しばらくたったら消える */
  _after(dt, bus) {
    this.t += dt;
    if (this.state === 'busted' && this.arrestBus) {
      // バスの右横・少し後ろへ寄せる（ゆっくり近づいて、向きもそろえる）
      const b = this.arrestBus, fx = Math.sin(b.h), fz = Math.cos(b.h);
      const tx = b.x - fz * 3.4 - fx * 1.2, tz = b.z + fx * 3.4 - fz * 1.2;
      const k = 1 - Math.exp(-dt * 3);
      this.x += (tx - this.x) * k;
      this.z += (tz - this.z) * k;
      let dh = b.h - this.h;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      this.h += dh * k;
      this.speed = 0;
      if (this.t > 1.6) {
        this.state = 'parked';
        this.arrestBus = null;
      }
    } else if (this.state === 'giveup') {
      this.speed = Math.max(0, this.speed - 7 * dt);
      this.x += Math.sin(this.h) * this.speed * dt;
      this.z += Math.cos(this.h) * this.speed * dt;
      if (this.speed <= 0) this.state = 'parked';
    }
    this.y = this.groundFn ? Math.max(0, this.groundFn(this.x, this.z)) : 0;
    const far = bus ? Math.hypot(bus.x - this.x, bus.z - this.z) : 0;
    if (this.t > 30 || far > 140) this.stop();
    this._sync(dt);
  }

  /** バスに吹っ飛ばされた */
  knock(vx, vz, vy) {
    if (this.state !== 'chase' && this.state !== 'watch') return;
    this.state = 'fly';
    this.vx = vx;
    this.vz = vz;
    this.vy = vy;
    this.w.set(Math.random() - 0.5, (Math.random() - 0.5) * 2, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.hypot(vx, vz) * 0.3);
    this.flyT = 0;
    this.proxy.solid = false;
  }

  _plan(target) {
    const from = { c: Math.floor(this.x / TILE), r: Math.floor(this.z / TILE) };
    let to = { c: Math.floor(target.x / TILE), r: Math.floor(target.z / TILE) };
    // 路地にいるバスは追えない：最後に大通りで見た場所へ向かう
    if (!isMainType(tileAt(to.c, to.r))) to = this.lastSeen || to;
    else this.lastSeen = to;
    const p = shortestPath(from, to, false);
    this.path = p ? p.path.map((t) => tileCenter(t.c, t.r)) : null;
    this.idx = 0;
  }

  /**
   * 追いかける。target はバス、maxSpeed は最高速 (m/s)。traffic を渡すと、ぶつかった車を跳ね飛ばす。
   * hold：バスが乗降中・遮断機待ちのあいだは手を出さず、少し後ろ（約 22m）で待ち構える
   */
  update(dt, target, maxSpeed, traffic, hold = false) {
    if (this.state === 'busted' || this.state === 'giveup' || this.state === 'parked') return this._after(dt, target);
    if (this.state === 'fly') {
      this.flyT += dt;
      this.vy -= 20 * dt;
      this.x += this.vx * dt;
      this.z += this.vz * dt;
      const gy = this.groundFn ? Math.max(0, this.groundFn(this.x, this.z)) : 0;
      this.y = Math.max(gy, this.y + this.vy * dt);
      if (this.y === gy) {
        this.vx *= Math.pow(0.1, dt);
        this.vz *= Math.pow(0.1, dt);
        this.vy = Math.abs(this.vy) > 3 ? -this.vy * 0.3 : 0;
      }
      const wl = this.w.length();
      if (wl > 1e-4) this.body.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(this.w.clone().divideScalar(wl), wl * dt));
      this.w.multiplyScalar(Math.pow(this.y > 0 ? 0.8 : 0.05, dt));
      if (this.flyT > 3.5) this.stop();
      this._sync(dt);
      return;
    }
    if (this.state === 'watch') {
      this._sync(dt);
      return;
    }
    if (this.state !== 'chase') return;
    this.t += dt;
    // 見張りの場所から追いはじめるときは、バスが横を通り過ぎてから路肩を出る（目の前に飛び出さない）
    if (this.pullOut > 0) {
      this.pullOut -= dt;
      // パトカーがまだバスの前か横にいる（バスの進む向きで 8m 以上後ろになっていない）うちは待つ
      const ahead = (this.x - target.x) * Math.sin(target.h || 0) + (this.z - target.z) * Math.cos(target.h || 0);
      if (this.pullOut > 0 && ahead > -8 && Math.hypot(target.x - this.x, target.z - this.z) < 45) {
        this.speed = 0;
        this._sync(dt);
        return;
      }
      this.pullOut = 0;
    }
    this.replan -= dt;
    if (this.replan <= 0 || !this.path) {
      this.replan = 0.6;
      this._plan(target);
    }
    // 経路の少し先を目指す。バスが近ければバスそのものへ
    const dB = Math.hypot(target.x - this.x, target.z - this.z);
    let tgt = { x: target.x, z: target.z };
    if (this.path && dB > 14) {
      let best = this.idx || 0, bd = Infinity;
      for (let i = best; i < Math.min(this.path.length, best + 5); i++) {
        const d = Math.hypot(this.path[i].x - this.x, this.path[i].z - this.z);
        if (d < bd) { bd = d; best = i; }
      }
      this.idx = best;
      tgt = this.path[Math.min(this.path.length - 1, best + 1)];
      if (Math.hypot(tgt.x - this.x, tgt.z - this.z) < 4 && best + 2 < this.path.length) tgt = this.path[best + 2];
    }
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    const dx = tgt.x - this.x, dz = tgt.z - this.z;
    const ang = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
    const turn = Math.max(-1, Math.min(1, ang * 2.5)) * (1.4 + 2.2 / (1 + this.speed / 8));
    this.h -= turn * dt;
    let vt = maxSpeed;
    if (Math.abs(ang) > 0.5) vt = Math.min(vt, 9);
    if (dB < 16) vt = Math.min(vt, (target.speed || 0) + 3 + dB * 0.3);
    // バスのすぐ後ろ（車体どうしがくっつく距離）では押さずに止まる
    if (dB < 9.5) vt = Math.min(vt, Math.max(0, (target.speed || 0) - 0.5));
    // 乗降中・遮断機待ち：少し離れたところで待ち構える（発車したら追跡再開）
    this.waiting = hold && dB < 30;
    if (hold) vt = Math.min(vt, Math.max(0, (dB - 22) * 0.8));
    // 踏切・跳ね橋の遮断機の手前では止まる（パトカーは飛ばない）
    if (this.stopper) {
      const ds = this.stopper.shouldStop(this.x, this.z, this.h);
      if (ds < 30) vt = Math.min(vt, Math.max(0, ds - 3) * 0.9);
    }
    // 追跡中でも、踏切の手前では一度止まって左右を確かめる（そのぶんバスとの差が開く）
    this.crossStop = false;
    if (this.rail) {
      const lim = crossingStopLimit(this, this.rail.approach(this.x, this.z, this.h), LEN / 2, this.speed, dt, 7, 1.2);
      if (lim < vt) {
        vt = lim;
        this.crossStop = true;
      }
    }
    this.speed += Math.max(-12 * dt, Math.min(7 * dt, vt - this.speed));
    const nfx = Math.sin(this.h), nfz = Math.cos(this.h);
    this.vx = nfx * this.speed;
    this.vz = nfz * this.speed;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    // 坂（峠）では地面の高さに合わせる
    this.y = this.groundFn ? Math.max(0, this.groundFn(this.x, this.z)) : 0;
    // 前にいる車は跳ね飛ばして進む
    if (traffic && this.speed > 6) {
      for (const car of traffic.cars) {
        if (car.state !== 'drive') continue;
        const ox = car.x - this.x, oz = car.z - this.z;
        if (ox * ox + oz * oz < 2.6 * 2.6) traffic.knock(car, this.vx * 0.8 + ox * 2, this.vz * 0.8 + oz * 2, 4 + this.speed * 0.3);
      }
    }
    this._sync(dt);
  }

  _sync(dt = 0) {
    this.group.position.set(this.x, this.y, this.z);
    if (this.state !== 'fly') this.group.rotation.set(0, this.h, 0);
    else this.group.rotation.set(0, this.h, 0);
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    const off = LEN / 2 - 1;
    this.proxy.circles[0].x = this.x + fx * off;
    this.proxy.circles[0].z = this.z + fz * off;
    this.proxy.circles[1].x = this.x - fx * off;
    this.proxy.circles[1].z = this.z - fz * off;
    this.proxy.x = this.x;
    this.proxy.z = this.z;
    this.proxy.h = this.h;
    // 赤色灯の点滅
    this.blink = (this.blink || 0) + dt;
    const on = Math.floor(this.blink * 5) % 2 === 0;
    // あきらめたパトカーは赤色灯を消す（御用のあとは回したまま）
    const lit = this.state === 'chase' || this.state === 'busted' || (this.state === 'parked' && !this.gaveUp) || this.state === 'fly';
    this.lamps[0].material = lit && on ? this.lampA : this.lampB;
    this.lamps[1].material = lit && !on ? this.lampA : this.lampB;
    this.glow.visible = lit;
    this.glow.material.opacity = this.state === 'chase' || this.state === 'busted' || this.state === 'parked' ? (on ? 0.9 : 0.5) : 0.2;
  }
}

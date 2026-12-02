// 天気と時間帯（晴れ・雨・夕方・夜）。空・霧・光・窓あかり・街灯・雨粒・車のライトをまとめて切り替える
import * as THREE from 'three';
import { windowNightTexture, houseNightTexture, glowTexture } from './textures.js';

export const WEATHERS = {
  day: { id: 'day', label: '晴れ', icon: '☀️', time: 'day', rain: false, note: '' },
  rain: { id: 'rain', label: '雨', icon: '☔', time: 'day', rain: true, note: '路面が濡れて滑りやすい' },
  dusk: { id: 'dusk', label: '夕方', icon: '🌇', time: 'dusk', rain: false, note: '' },
  night: { id: 'night', label: '夜', icon: '🌙', time: 'night', rain: false, note: '暗いので早めにブレーキ' },
  nightrain: { id: 'nightrain', label: '雨の夜', icon: '🌧️', time: 'night', rain: true, note: '暗くて滑りやすい' },
};

/** 通常運行の天気をくじで決める（晴れが多め） */
export function pickWeather(rnd) {
  const table = [['day', 48], ['rain', 15], ['dusk', 17], ['night', 13], ['nightrain', 7]];
  let r = rnd() * table.reduce((a, t) => a + t[1], 0);
  for (const [id, w] of table) {
    if ((r -= w) < 0) return id;
  }
  return 'day';
}

/** 雨の日の走り（グリップ・ブレーキの効き） */
export function weatherGrip(id) {
  return WEATHERS[id] && WEATHERS[id].rain ? { grip: 0.74, brake: 0.88 } : { grip: 1, brake: 1 };
}

// 時間帯ごとの色と光
const LOOK = {
  day: { top: '#5d9be0', hor: '#d7e7f2', fog: '#d7e7f2', hemiSky: '#e6f0ff', hemiGround: '#8f8470', hemi: 1.55, sun: '#fff0d8', sunI: 2.1, sunPos: [-60, 110, 40], cloud: '#f7fbff', mount: '#ffffff', night: 0, signs: 0x222222 },
  dusk: { top: '#34427f', hor: '#ffa36b', fog: '#e9a888', hemiSky: '#ffcaa8', hemiGround: '#6a5262', hemi: 1.15, sun: '#ff9a52', sunI: 2.0, sunPos: [-150, 42, 70], cloud: '#ffb89c', mount: '#c28fa0', night: 0.45, signs: 0x555555 },
  night: { top: '#03050d', hor: '#1d2846', fog: '#141b31', hemiSky: '#6a82c8', hemiGround: '#1d1d26', hemi: 0.62, sun: '#9fb4ff', sunI: 0.42, sunPos: [70, 120, -50], cloud: '#2b3550', mount: '#3a4766', night: 1, signs: 0x9a9a9a },
};
const RAINY = {
  day: { top: '#6c7986', hor: '#aeb8c0', fog: '#a3aeb7', sunI: 0.55, cloud: '#c5ccd3', mount: '#9aa6b2' },
  dusk: { top: '#3a3f5e', hor: '#a88a86', fog: '#94838a', sunI: 0.7, cloud: '#9d8f96', mount: '#7f7486' },
  night: { top: '#04060b', hor: '#141a28', fog: '#0f141f', sunI: 0.25, cloud: '#1f2533', mount: '#2b3448' },
};

export class Atmosphere {
  constructor({ scene, renderer, hemi, sun, sky, city }) {
    Object.assign(this, { scene, renderer, hemi, sun, sky, city });
    this.id = 'day';
    this.k = { night: 0, rain: 0 };
    // 夜の窓あかり（昼は emissive を黒にしておく）
    const mats = city.materials;
    this.nightMats = [];
    if (mats.facade) {
      mats.facade.emissiveMap = windowNightTexture();
      mats.facade.emissive = new THREE.Color(0x000000);
      mats.facade.needsUpdate = true;
      this.nightMats.push([mats.facade, 1.15]);
    }
    if (mats.house) {
      mats.house.emissiveMap = houseNightTexture();
      mats.house.emissive = new THREE.Color(0x000000);
      mats.house.needsUpdate = true;
      this.nightMats.push([mats.house, 1.0]);
    }
    this.groundColor = mats.ground ? mats.ground.color.clone() : null;
    this._buildLamps();
    this._buildRain();
    this._buildCarLights();
  }

  /** 電柱の街灯（光の玉と、道路に落ちる光だまり） */
  _buildLamps() {
    const poles = this.city.poles || [];
    const glow = glowTexture();
    const pos = [];
    const pool = [];
    const uv = [];
    const idx = [];
    for (const p of poles) {
      const h = Math.abs(Math.sin(p.rotY)) < 0.5; // 東西の道路（北側の歩道）→ 光は南へ
      const ox = h ? 0 : 1.4, oz = h ? 1.4 : 0;
      pos.push(p.x + ox, 6.6, p.z + oz);
      // 光だまり（道路側へ 3m ずらした円）
      const cx = p.x + ox * 2.4, cz = p.z + oz * 2.4, R = 6.5;
      const b = pool.length / 3;
      pool.push(cx - R, 0.06, cz - R, cx + R, 0.06, cz - R, cx + R, 0.06, cz + R, cx - R, 0.06, cz + R);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.lampMat = new THREE.PointsMaterial({ map: glow, color: 0xffd9a0, size: 4.2, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.lamps = new THREE.Points(g, this.lampMat);
    this.lamps.frustumCulled = false;
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pool, 3));
    pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    pg.setIndex(idx);
    this.poolMat = new THREE.MeshBasicMaterial({ map: glow, color: 0xffc77a, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.pools = new THREE.Mesh(pg, this.poolMat);
    this.pools.renderOrder = 1;
    this.scene.add(this.lamps, this.pools);
  }

  /** 雨粒（カメラのまわりの箱の中を降り続ける線） */
  _buildRain() {
    const N = 1400;
    this.drops = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * 70;
      this.drops[i * 3 + 1] = Math.random() * 34;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    this.rainPos = new Float32Array(N * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xdde6ee, transparent: true, opacity: 0.62, depthWrite: false, fog: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.scene.add(this.rain);
  }

  /** 夜の車のライト（前は白、後ろは赤。バスとほかの車ぜんぶを 1 つの点群で） */
  _buildCarLights() {
    const MAX = 160;
    this.lightPos = new Float32Array(MAX * 3);
    this.lightCol = new Float32Array(MAX * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.lightPos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.lightCol, 3));
    g.setDrawRange(0, 0);
    this.carLights = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTexture(), size: 2.2, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.carLights.frustumCulled = false;
    this.scene.add(this.carLights);
    // バスの前照灯（地面を照らす）
    this.head = new THREE.SpotLight(0xfff1d0, 0, 60, 0.55, 0.55, 1.2);
    this.head.castShadow = false;
    this.scene.add(this.head, this.head.target);
    // 前照灯が路面に落とす光
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(9, 22), new THREE.MeshBasicMaterial({ map: glowTexture('rgba(255,250,230,1)', 'rgba(255,240,200,0.4)'), color: 0xfff0c8, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.beam.rotation.x = -Math.PI / 2;
    this.beam.renderOrder = 1;
    this.beam.visible = false;
    this.scene.add(this.beam);
  }

  /** 夜の停留所まわりのネオン看板（夜だけ光る。山の停留所にはつけない） */
  addNeon(stops) {
    if (this.neon) return;
    const colors = ['#ff3d9a', '#3df2ff', '#ffe23d', '#7dff6a', '#ff7a2e', '#b06bff'];
    const pos = [], col = [], idx = [];
    const gp = [], gc = [];
    let seed = 99;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const c = new THREE.Color();
    const box = (x0, y0, z0, x1, y1, z1, color) => {
      const b = pos.length / 3;
      const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
      for (const p of v) {
        pos.push(...p);
        col.push(color.r, color.g, color.b);
      }
      for (const f of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7]]) idx.push(b + f[0], b + f[1], b + f[2], b + f[0], b + f[2], b + f[3]);
    };
    for (const s of stops) {
      if (s.terminal || s.pole.x > 470) continue;
      const cx = s.curbDir.x, cz = s.curbDir.z, ax = s.along.x, az = s.along.z;
      for (let k = -2; k <= 2; k++) {
        if (rnd() < 0.25) continue;
        c.set(colors[Math.floor(rnd() * colors.length)]);
        const bx = s.pole.x + cx * 2.4 + ax * (k * 4.2 + (rnd() - 0.5)), bz = s.pole.z + cz * 2.4 + az * (k * 4.2 + (rnd() - 0.5));
        const h = 2.2 + rnd() * 2.6, y0 = 3.6 + rnd() * 2;
        // 壁から道へ突き出した縦長の看板
        const hw = 0.12, out = 1.0;
        const xa = Math.min(bx, bx - cx * out) - Math.abs(az) * hw, xb = Math.max(bx, bx - cx * out) + Math.abs(az) * hw;
        const za = Math.min(bz, bz - cz * out) - Math.abs(ax) * hw, zb = Math.max(bz, bz - cz * out) + Math.abs(ax) * hw;
        box(xa, y0, za, xb, y0 + h, zb, c);
        for (let t = 0.2; t < 1; t += 0.3) {
          gp.push(bx - cx * out * 0.5, y0 + h * t, bz - cz * out * 0.5);
          gc.push(c.r, c.g, c.b);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    this.neon = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }));
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    pg.setAttribute('color', new THREE.Float32BufferAttribute(gc, 3));
    this.neonGlow = new THREE.Points(pg, new THREE.PointsMaterial({ map: glowTexture(), size: 3.2, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.neon.visible = this.neonGlow.visible = this.k.night > 0.6;
    this.scene.add(this.neon, this.neonGlow);
  }

  get rainy() {
    return !!(WEATHERS[this.id] && WEATHERS[this.id].rain);
  }
  get dark() {
    return this.k.night;
  }

  /** 天気を切り替える */
  set(id, fogFar = 220) {
    const w = WEATHERS[id] || WEATHERS.day;
    this.id = w.id;
    const L = { ...LOOK[w.time] };
    if (w.rain) Object.assign(L, RAINY[w.time], { hemi: L.hemi * 0.78 });
    this.k.night = L.night;
    this.k.rain = w.rain ? 1 : 0;
    // 空・霧
    this.sky.setColors(L.top, L.hor, L.cloud, L.mount);
    const fog = new THREE.Color(L.fog);
    this.scene.fog.color.copy(fog);
    this.renderer.setClearColor(fog);
    this.fogFar = fogFar * (w.rain ? 0.72 : w.time === 'night' ? 0.85 : 1);
    this.scene.fog.far = this.fogFar;
    this.scene.fog.near = Math.min(w.rain ? 25 : 60, this.fogFar * 0.25);
    // 光
    this.hemi.color.set(L.hemiSky);
    this.hemi.groundColor.set(L.hemiGround);
    this.hemi.intensity = L.hemi;
    this.baseHemi = this.hemi.intensity;
    this.sun.color.set(L.sun);
    this.sun.intensity = L.sunI;
    this.sunOffset = L.sunPos;
    // 窓あかり・看板
    for (const [m, k] of this.nightMats) {
      m.emissive.setScalar(this.k.night * k);
    }
    const mats = this.city.materials;
    if (mats.signs) mats.signs.emissive.setHex(L.signs);
    // 濡れた路面は暗く
    if (this.groundColor) mats.ground.color.copy(this.groundColor).multiplyScalar(w.rain ? 0.72 : 1);
    // 街灯は夕方から
    this.lamps.visible = this.pools.visible = this.k.night > 0.3;
    this.lampMat.opacity = this.k.night;
    this.poolMat.opacity = 0.32 * this.k.night;
    this.rain.visible = w.rain;
    if (this.neon) this.neon.visible = this.neonGlow.visible = this.k.night > 0.6;
    this.carLights.visible = this.k.night > 0.3;
    this.head.intensity = this.k.night > 0.3 ? 140 * this.k.night : 0;
    this.beam.visible = this.k.night > 0.3;
    this.beam.material.opacity = 0.28 * this.k.night;
  }

  /** 毎フレーム：雨粒を降らせ、車のライトを車に合わせる */
  update(dt, camera, bus, cars = [], extra = []) {
    if (this.rain.visible) {
      const d = this.drops, p = this.rainPos;
      const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
      const vy = 26, sx = 2.5, sz = 1.2; // 少し斜めに降る
      const n = d.length / 3;
      for (let i = 0; i < n; i++) {
        let x = d[i * 3], y = d[i * 3 + 1], z = d[i * 3 + 2];
        y -= vy * dt;
        x += sx * dt;
        z += sz * dt;
        if (y < -8) {
          y += 34;
          x = (Math.random() - 0.5) * 70;
          z = (Math.random() - 0.5) * 70;
        }
        // カメラを中心に、はみ出したら反対側へ
        const wx = cx + (((x + 35) % 70) + 70) % 70 - 35;
        const wz = cz + (((z + 35) % 70) + 70) % 70 - 35;
        d[i * 3] = x;
        d[i * 3 + 1] = y;
        d[i * 3 + 2] = z;
        const wy = cy - 10 + y;
        p[i * 6] = wx;
        p[i * 6 + 1] = wy;
        p[i * 6 + 2] = wz;
        p[i * 6 + 3] = wx - sx * 0.045;
        p[i * 6 + 4] = wy + vy * 0.045;
        p[i * 6 + 5] = wz - sz * 0.045;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    if (!this.carLights.visible) return;
    // 前照灯
    const fx = Math.sin(bus.h), fz = Math.cos(bus.h);
    const by = (bus.gy || 0) + (bus.air || 0);
    this.head.position.set(bus.x + fx * 5.4, by + 1.2, bus.z + fz * 5.4);
    this.head.target.position.set(bus.x + fx * 22, by, bus.z + fz * 22);
    this.beam.position.set(bus.x + fx * 15, (bus.gy || 0) + 0.07, bus.z + fz * 15);
    this.beam.rotation.z = bus.h;
    this.beam.visible = !bus.airborne;
    // 車のライト
    const P = this.lightPos, C = this.lightCol;
    let k = 0;
    const put = (x, y, z, r, g, b) => {
      if (k >= P.length / 3) return;
      P[k * 3] = x;
      P[k * 3 + 1] = y;
      P[k * 3 + 2] = z;
      C[k * 3] = r;
      C[k * 3 + 1] = g;
      C[k * 3 + 2] = b;
      k++;
    };
    const lightsFor = (x, y, z, h, len, wid, hy) => {
      const fx2 = Math.sin(h), fz2 = Math.cos(h), rx = -fz2, rz = fx2;
      for (const s of [-1, 1]) {
        put(x + fx2 * (len / 2 + 0.1) + rx * wid * 0.36 * s, y + hy, z + fz2 * (len / 2 + 0.1) + rz * wid * 0.36 * s, 1, 0.95, 0.8);
        put(x - fx2 * (len / 2 + 0.1) + rx * wid * 0.4 * s, y + hy + 0.15, z - fz2 * (len / 2 + 0.1) + rz * wid * 0.4 * s, 0.9, 0.08, 0.05);
      }
    };
    lightsFor(bus.x, by, bus.z, bus.h, 10.5, 2.5, 0.85);
    for (const o of extra) if (o) lightsFor(o.x, o.y || 0, o.z, o.h, o.len || 10.5, o.wid || 2.5, o.hy || 0.85);
    const cx = camera.position.x, cz = camera.position.z;
    for (const c of cars) {
      if (c.state !== 'drive') continue;
      if (Math.abs(c.x - cx) > 160 || Math.abs(c.z - cz) > 160) continue;
      lightsFor(c.x, 0, c.z, c.h, c.spec ? c.spec.len : 4.4, c.spec ? c.spec.wid : 1.7, 0.6);
    }
    this.carLights.geometry.setDrawRange(0, k);
    this.carLights.geometry.attributes.position.needsUpdate = true;
    this.carLights.geometry.attributes.color.needsUpdate = true;
  }
}

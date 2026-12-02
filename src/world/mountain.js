// 峠（街の東の山）：つづら折りの峠道の高さと、山の地形・道路・ガードレール・木・茶屋・温泉街の見た目。
// 道の高さは「峠道に沿って進んだ距離 s」で決める（上り → 峠の茶屋 → 下り）。停留所のまわりは平らにする。
import * as THREE from 'three';
import { MeshBuilder } from './meshBuilder.js';
import { TILE, T, tileAt, isDrivableType, MOUNTAIN_X0, CITY_N } from './map.js';

// 峠道の中心線（2 車線の真ん中）。E1 → S1 → W1 → S2 → E2 → S3 → W2 → S4 → W3
const PTS = [
  [448, 32], [616, 32], [616, 80], [488, 80], [488, 128], [616, 128], [616, 176], [488, 176], [488, 224], [448, 224],
];
// 中心線を「直線＋角を丸めた円弧」に分ける（角で道の高さが急に折れて、バスが跳ねないように）
const FILLET = 9;
const SEGS = [];
{
  let s = 0;
  const dirs = [];
  for (let i = 0; i < PTS.length - 1; i++) {
    const [ax, az] = PTS[i], [bx, bz] = PTS[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    dirs.push([(bx - ax) / len, (bz - az) / len, len]);
  }
  for (let i = 0; i < dirs.length; i++) {
    const [dx, dz, len] = dirs[i];
    const cutA = i > 0 ? FILLET : 0, cutB = i < dirs.length - 1 ? FILLET : 0;
    const ax = PTS[i][0] + dx * cutA, az = PTS[i][1] + dz * cutA;
    const L = len - cutA - cutB;
    SEGS.push({ type: 'line', ax, az, dx, dz, len: L, s0: s, bx: ax + dx * L, bz: az + dz * L });
    s += L;
    if (i < dirs.length - 1) {
      // 角の円弧（中心は曲がる側）
      const [ex, ez] = dirs[i + 1];
      const [vx, vz] = PTS[i + 1];
      const cx = vx - dx * FILLET + ex * FILLET, cz = vz - dz * FILLET + ez * FILLET;
      const a0 = Math.atan2(vz - dz * FILLET - cz, vx - dx * FILLET - cx);
      const a1 = Math.atan2(vz + ez * FILLET - cz, vx + ex * FILLET - cx);
      let da = a1 - a0;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const alen = Math.abs(da) * FILLET;
      SEGS.push({ type: 'arc', cx, cz, R: FILLET, a0, da, len: alen, s0: s });
      s += alen;
    }
  }
}
export const PASS_LENGTH = SEGS[SEGS.length - 1].s0 + SEGS[SEGS.length - 1].len;

/** 区間 g の上でいちばん近い点：{ d: 距離, s: 道に沿った距離, x, z } */
function project(g, x, z) {
  if (g.type === 'line') {
    const t = Math.max(0, Math.min(g.len, (x - g.ax) * g.dx + (z - g.az) * g.dz));
    const px = g.ax + g.dx * t, pz = g.az + g.dz * t;
    return { d: Math.hypot(x - px, z - pz), s: g.s0 + t };
  }
  const sign = Math.sign(g.da);
  const ang = Math.atan2(z - g.cz, x - g.cx);
  let u = (((ang - g.a0) * sign) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  const span = Math.abs(g.da);
  if (u > span) u = u - span < Math.PI * 2 - u ? span : 0;
  const a = g.a0 + sign * u;
  const px = g.cx + Math.cos(a) * g.R, pz = g.cz + Math.sin(a) * g.R;
  return { d: Math.hypot(x - px, z - pz), s: g.s0 + u * g.R };
}

/** いちばん近い峠道の点（距離 d と、道に沿った距離 s） */
export function nearestOnPass(x, z) {
  let best = { d: Infinity, s: 0 };
  for (const g of SEGS) {
    const p = project(g, x, z);
    if (p.d < best.d) best = p;
  }
  return best;
}

// 停留所（峠入口・見晴らし台・峠の茶屋・温泉街）の道に沿った位置。ここは平らにする
const stopS = (c, r) => nearestOnPass(c * TILE + TILE / 2, r * TILE + TILE / 2).s;
const S_ENTRY = stopS(62, 3), S_VIEW = stopS(68, 10), S_CHAYA = stopS(68, 15), S_ONSEN = stopS(68, 22);
const S_FOOT = SEGS[SEGS.length - 1].s0; // ふもと（最後の直線の始まり）
// 高さの節目 [s, 高さ m]
const KEYS = [
  [0, 0], [S_ENTRY - 18, 0], [S_ENTRY + 20, 0], // 峠入口
  [S_VIEW - 18, 20], [S_VIEW + 18, 20], // 見晴らし台
  [S_CHAYA - 18, 34], [S_CHAYA + 18, 34], // 峠の茶屋（いちばん高い）
  [S_ONSEN - 18, 14], [S_ONSEN + 18, 14], // 温泉街
  [S_FOOT, 0], [PASS_LENGTH + 10, 0], // ふもと
];
export const SUMMIT = 34;

// 1m ごとの高さの表（折れ線を 2 回ならして、坂の始まりと終わりをなめらかに：頂上で飛び出さないように）
const PROFILE = (() => {
  const n = Math.ceil(PASS_LENGTH) + 12;
  let a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let k = 0;
    while (k < KEYS.length - 2 && KEYS[k + 1][0] < i) k++;
    const [s0, h0] = KEYS[k], [s1, h1] = KEYS[k + 1];
    a[i] = s1 > s0 ? h0 + (h1 - h0) * Math.min(1, Math.max(0, (i - s0) / (s1 - s0))) : h1;
  }
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(n);
    const W = 6;
    for (let i = 0; i < n; i++) {
      let sum = 0, cnt = 0;
      for (let j = i - W; j <= i + W; j++) {
        sum += a[Math.max(0, Math.min(n - 1, j))];
        cnt++;
      }
      b[i] = sum / cnt;
    }
    a = b;
  }
  return a;
})();

/** 峠道に沿った距離 s での道の高さ */
export function passHeight(s) {
  if (s <= 0) return PROFILE[0];
  const i = Math.floor(s);
  if (i >= PROFILE.length - 1) return PROFILE[PROFILE.length - 1];
  const f = s - i;
  return PROFILE[i] * (1 - f) + PROFILE[i + 1] * f;
}

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// 山肌のでこぼこ（決まった形）
const noise = (x, z) => 0.5 + 0.25 * Math.sin(x * 0.045 + z * 0.021) + 0.15 * Math.sin(x * 0.011 - z * 0.037 + 1.7) + 0.1 * Math.sin((x + z) * 0.083);

/** 山の地面の高さ（道とその路肩は道の高さ、離れるほど山が盛り上がる） */
export function terrainHeight(x, z) {
  const near = nearestOnPass(x, z);
  const road = passHeight(near.s);
  if (near.d < 10.6) return road;
  // 近くの道の高さを距離で混ぜる（段々になった斜面）
  let sw = 0, sh = 0;
  for (const g of SEGS) {
    if (g.type !== 'line') continue;
    const p = project(g, x, z);
    const w = 1 / (p.d * p.d + 30);
    sw += w;
    sh += w * passHeight(p.s);
  }
  const mix = sh / sw;
  const k = smooth(10.6, 22, near.d);
  const bump = smooth(14, 50, near.d) * (6 + 16 * noise(x, z)) + smooth(60, 160, near.d) * 22;
  const edge = smooth(MOUNTAIN_X0, MOUNTAIN_X0 + 28, x) * smooth(240, 214, z) + (z < 214 ? 0 : 0);
  const h = road * (1 - k) + (mix + bump) * k;
  // 街との境目（x = 480）と川べり（z = 232）では地面の高さ 0 に下ろす
  return Math.max(0, near.d < 22 ? h : h * Math.max(edge, z < 0 ? 1 : 0));
}

/** バスが走る地面の高さ（山の外なら null） */
export function mountainGround(x, z) {
  if (x < MOUNTAIN_X0 - 32 || z > 236) return null;
  const near = nearestOnPass(x, z);
  if (near.d > 12.5) return x < MOUNTAIN_X0 ? null : terrainHeight(x, z);
  return passHeight(near.s);
}

// ---------------- 見た目 ----------------
const isMountainRoad = (c, r) => c >= CITY_N && isDrivableType(tileAt(c, r));

export function buildMountain(scene, { decorDensity = 1, stops = [] } = {}) {
  const group = new THREE.Group();
  group.name = 'mountain';

  // 地形（4m 格子）
  const X0 = MOUNTAIN_X0, X1 = 760, Z0 = -120, Z1 = 240, STEP = 4;
  const nx = Math.round((X1 - X0) / STEP) + 1, nz = Math.round((Z1 - Z0) / STEP) + 1;
  const pos = new Float32Array(nx * nz * 3);
  const col = new Float32Array(nx * nz * 3);
  const c = new THREE.Color();
  const grass = new THREE.Color('#6f9a4f'), dark = new THREE.Color('#4f7a3c'), rock = new THREE.Color('#9a9484'), dry = new THREE.Color('#a8a56a');
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = X0 + i * STEP, z = Z0 + j * STEP;
      const near = nearestOnPass(x, z);
      let h = terrainHeight(x, z);
      if (near.d < 12) h -= 0.35; // 道の下に潜らせる（道路面が上に見えるように）
      const k = (j * nx + i) * 3;
      pos[k] = x;
      pos[k + 1] = h;
      pos[k + 2] = z;
      const n = noise(x * 1.7, z * 1.3);
      c.copy(grass).lerp(dark, Math.min(1, h / 60) * 0.8 + n * 0.2);
      if (near.d < 13) c.copy(dry).lerp(grass, 0.4);
      else if (h > 40 && n > 0.62) c.lerp(rock, 0.55);
      col[k] = c.r;
      col[k + 1] = c.g;
      col[k + 2] = c.b;
    }
  }
  const idx = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  tg.setIndex(idx);
  tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ vertexColors: true }));
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  group.add(terrain);

  // 道路（2m ごとに分けて、坂に沿わせる）
  const R = new MeshBuilder();
  const M = new MeshBuilder(); // 白線・黄線・ガードレール・木・建物
  const yAt = (x, z) => passHeight(nearestOnPass(x, z).s);
  const asphalt = '#55595f', shoulder = '#8b8577';
  for (let r = 0; r < 40; r++) {
    for (let cc = CITY_N; cc < 80; cc++) {
      if (!isMountainRoad(cc, r)) continue;
      const x0 = cc * TILE, z0 = r * TILE;
      const S = 2;
      for (let a = 0; a < TILE; a += S) {
        for (let b = 0; b < TILE; b += S) {
          const xa = x0 + a, xb = xa + S, za = z0 + b, zb = za + S;
          R.quad([xa, yAt(xa, zb) + 0.03, zb], [xb, yAt(xb, zb) + 0.03, zb], [xb, yAt(xb, za) + 0.03, za], [xa, yAt(xa, za) + 0.03, za], asphalt);
        }
      }
      // 路肩（山側・谷側の 2.5m）
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (isDrivableType(tileAt(cc + dc, r + dr))) continue;
        for (let a = 0; a < TILE; a += 2) {
          let p;
          if (dr === 0) {
            const xe = dc > 0 ? x0 + TILE : x0, xo = xe + dc * 2.5;
            const za = z0 + a, zb = za + 2;
            p = dc > 0 ? [[xe, za], [xe, zb], [xo, zb], [xo, za]] : [[xo, za], [xo, zb], [xe, zb], [xe, za]];
          } else {
            const ze = dr > 0 ? z0 + TILE : z0, zo = ze + dr * 2.5;
            const xa = x0 + a, xb = xa + 2;
            p = dr > 0 ? [[xa, zo], [xb, zo], [xb, ze], [xa, ze]] : [[xa, ze], [xb, ze], [xb, zo], [xa, zo]];
          }
          R.quad(...p.map(([x, z]) => [x, yAt(x, z) + 0.02, z]), shoulder);
          // ガードレール（路肩の外側）
          const [ax, az] = dr === 0 ? [dc > 0 ? x0 + TILE + 2.4 : x0 - 2.4, z0 + a] : [x0 + a, dr > 0 ? z0 + TILE + 2.4 : z0 - 2.4];
          const [bx, bz] = dr === 0 ? [ax, az + 2] : [ax + 2, az];
          const ya = yAt(ax, az) + 0.55, yb = yAt(bx, bz) + 0.55;
          const nxr = dr === 0 ? dc : 0, nzr = dr === 0 ? 0 : dr;
          M.quad([ax, ya - 0.18, az], [bx, yb - 0.18, bz], [bx, yb + 0.18, bz], [ax, ya + 0.18, az], '#e8e8e4');
          M.quad([bx + nxr * 0.05, yb - 0.18, bz + nzr * 0.05], [ax + nxr * 0.05, ya - 0.18, az + nzr * 0.05], [ax + nxr * 0.05, ya + 0.18, az + nzr * 0.05], [bx + nxr * 0.05, yb + 0.18, bz + nzr * 0.05], '#cfcfca');
          if (a % 4 === 0) M.box(ax - 0.07, ya - 0.75, az - 0.07, ax + 0.07, ya + 0.1, az + 0.07, '#9a9a96');
        }
      }
    }
  }
  // 中央線（黄色の実線：峠は追い越し禁止）と外側線
  for (const g of SEGS) {
    if (g.type !== 'line' || (g.bx < MOUNTAIN_X0 && g.ax < MOUNTAIN_X0)) continue;
    const px = -g.dz, pz = g.dx;
    for (let t = 2; t < g.len - 2; t += 2) {
      const t1 = Math.min(g.len - 2, t + 2);
      for (const [off, w, color] of [[0, 0.14, '#f2c230'], [7.4, 0.1, '#e8e8e2'], [-7.4, 0.1, '#e8e8e2']]) {
        const P = (tt, o) => {
          const x = g.ax + g.dx * tt + px * o, z = g.az + g.dz * tt + pz * o;
          if (x < MOUNTAIN_X0) return null;
          return [x, yAt(x, z) + 0.06, z];
        };
        const a0 = P(t, off - w), a1 = P(t1, off - w), b1 = P(t1, off + w), b0 = P(t, off + w);
        if (a0 && a1 && b1 && b0) M.quad(a0, b0, b1, a1, color);
      }
    }
  }

  // 木（道から離れた斜面に）
  let seed = 4242;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const nTrees = Math.round(900 * decorDensity);
  for (let i = 0; i < nTrees; i++) {
    const x = X0 + 6 + rnd() * (X1 - X0 - 12), z = Z0 + 6 + rnd() * (Z1 - Z0 - 30);
    const near = nearestOnPass(x, z);
    if (near.d < 15) continue;
    const h = terrainHeight(x, z);
    if (h < 0.5 && x < MOUNTAIN_X0 + 20) continue;
    const s = 0.8 + rnd() * 0.9;
    const green = ['#2f5d34', '#3b6b3a', '#295231', '#46783f'][i % 4];
    M.cylinder(x, h - 0.3, z, 0.18 * s, 1.6 * s, '#5a4532', 5);
    M.cone(x, h + 1.0 * s, z, 1.5 * s, 4.2 * s, green, 6);
    if (rnd() < 0.5) M.cone(x, h + 2.8 * s, z, 1.1 * s, 3.0 * s, green, 6);
  }

  // 停留所まわりの建物（茶屋・温泉宿・見晴らし台）
  const atStop = (name) => stops.find((s) => s.name === name);
  const house = (cx, cz, w, d, h, wall, roof, base) => {
    M.box(cx - w / 2, base - 3, cz - d / 2, cx + w / 2, base + h, cz + d / 2, wall, { topColor: roof });
    M.box(cx - w / 2 - 0.4, base + h, cz - d / 2 - 0.4, cx + w / 2 + 0.4, base + h + 0.5, cz + d / 2 + 0.4, roof);
  };
  const beside = (s, out = 14) => {
    // 停留所の歩道の外側
    const x = s.pole.x + s.curbDir.x * out, z = s.pole.z + s.curbDir.z * out;
    return { x, z, y: passHeight(nearestOnPass(s.pole.x, s.pole.z).s) };
  };
  const chaya = atStop('峠の茶屋');
  if (chaya) {
    const p = beside(chaya, 9);
    house(p.x, p.z, 9, 6, 3.4, '#8a6a48', '#3d3a36', p.y);
    M.box(p.x - 4.2, p.y + 2.2, p.z - 3.2 * chaya.curbDir.z, p.x + 4.2, p.y + 2.9, p.z - 3.05 * chaya.curbDir.z - 0.02, '#c0392b'); // のれん
    M.cylinder(p.x + 6, p.y, p.z, 0.06, 2.4, '#7a5a3a', 5);
    M.cone(p.x + 6, p.y + 2.3, p.z, 1.6, 0.7, '#d23a2a', 10); // 野点傘
    M.box(p.x + 5, p.y, p.z - 0.4, p.x + 7, p.y + 0.5, p.z + 0.4, '#c0392b'); // 縁台
  }
  const onsen = atStop('温泉街');
  if (onsen) {
    for (const [dx, w, h, colr] of [[-14, 10, 6, '#d9c9a6'], [0, 12, 8.5, '#e6dcc4'], [14, 9, 5.5, '#cdb894']]) {
      const p = beside(onsen, 12);
      house(p.x + dx * onsen.along.x, p.z + dx * onsen.along.z, w, 8, h, colr, '#4a4f57', p.y);
    }
  }
  const view = atStop('見晴らし台');
  if (view) {
    const p = beside(view, 6);
    M.box(p.x - 0.08, p.y, p.z - 0.08, p.x + 0.08, p.y + 1.3, p.z + 0.08, '#555');
    M.box(p.x - 0.45, p.y + 1.25, p.z - 0.15, p.x + 0.45, p.y + 1.55, p.z + 0.15, '#2f3640'); // 望遠鏡
  }
  // 峠の看板（峠の茶屋の向かい）
  {
    const x = 68 * TILE + 4 + 11.5, z = 16 * TILE - 11.5;
    const y = passHeight(S_CHAYA);
    M.box(x - 0.1, y, z - 0.1, x + 0.1, y + 3.2, z + 0.1, '#6b4f35');
    M.box(x + 3.9, y, z - 0.1, x + 4.1, y + 3.2, z + 0.1, '#6b4f35');
  }

  const rm = new THREE.Mesh(R.build(), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  rm.receiveShadow = true;
  const mm = new THREE.Mesh(M.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mm.castShadow = true;
  mm.receiveShadow = true;
  group.add(rm, mm);
  scene.add(group);
  return { group };
}

/** 峠道の上か（ミニマップ・カメラ用） */
export function inMountain(x, z) {
  return x >= MOUNTAIN_X0 && z < 240;
}

export { T };

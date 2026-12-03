// 跳ね橋：C 通りの橋（川の上の部分）がときどき跳ね上がる。鐘が鳴って遮断機が下りたら止まって待つか、
// 限界突破で跳ね上がった橋から飛んで向こう岸へ（届かなければ川へドボン）。
import * as THREE from 'three';
import { MeshBuilder } from '../world/meshBuilder.js';

// 動く部分：x 296〜312（C 通り）、z 240〜272（川の上）。北と南の 2 枚の橋桁が、それぞれの岸を軸に跳ね上がる
// 上がりきると約 60°：すき間 16m・先端の高さ 14m。限界突破（時速 95km 前後）でないと届かない。上がりかけなら普通の速さでも飛べる
export const BRIDGE = { x0: 296, x1: 312, z0: 240, z1: 272, leaf: 16, gateN: 235, gateS: 277, maxAngle: 1.05 };

const PHASES = [
  ['warn', 4], // 鐘・遮断機が下りる
  ['rise', 5],
  ['up', 6],
  ['lower', 5],
];

function leafGeo() {
  // 橋桁 1 枚（z = 0〜16、上面が y = 0）
  const m = new MeshBuilder();
  const W = 8, L = BRIDGE.leaf;
  m.box(-W, -0.9, 0, W, 0, L, '#4b4e53', { topColor: '#4b4e53' });
  // センターライン（黄）と車線の外側線（白）
  m.box(-0.12, 0.005, 0.5, 0.12, 0.02, L - 0.5, '#f2c230');
  for (const x of [-W + 0.6, W - 0.6]) m.box(x - 0.1, 0.005, 0.3, x + 0.1, 0.02, L - 0.3, '#e8e8e2');
  // 欄干
  for (const sx of [-1, 1]) {
    const xa = sx < 0 ? -W - 0.45 : W, xb = sx < 0 ? -W : W + 0.45;
    m.box(xa, -0.9, 0, xb, 1.05, L, '#c9c6bd', { topColor: '#e0ddd5' });
    m.box(xa - 0.05, 1.05, 0, xb + 0.05, 1.18, L, '#3f6e8c');
  }
  // 先端の黄黒しま（跳ね上がると見える）
  for (let k = 0; k < 8; k++) m.box(-W + k * 2, -0.9, L - 0.02, -W + k * 2 + 1, 0, L + 0.02, k % 2 ? '#111111' : '#ffd400');
  // 軸のそばのおもり
  m.box(-W + 0.5, -3.2, -2.5, W - 0.5, -0.9, 0.5, '#6f6b63');
  return m.build();
}

/** 鐘が鳴りはじめてから遮断機が上がるまでの秒数 */
const CLOSE_SEC = PHASES.reduce((a, p) => a + p[1], 0);

export class Drawbridge {
  constructor(scene, { period = 40 } = {}) {
    this.period = period;
    this.angle = 0;
    this.phase = 'down';
    this.timer = Infinity;
    this.auto = false; // true なら一定の間隔で勝手に上がる（暴走モード）
    this.closeSec = CLOSE_SEC;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const geo = leafGeo();
    this.north = new THREE.Group();
    this.north.position.set((BRIDGE.x0 + BRIDGE.x1) / 2, 0, BRIDGE.z0);
    const n = new THREE.Mesh(geo, mat);
    n.castShadow = true;
    n.receiveShadow = true;
    this.north.add(n);
    this.south = new THREE.Group();
    this.south.position.set((BRIDGE.x0 + BRIDGE.x1) / 2, 0, BRIDGE.z1);
    const sm = new THREE.Mesh(geo, mat);
    sm.rotation.y = Math.PI; // 南の桁は北へ伸びる
    sm.castShadow = true;
    sm.receiveShadow = true;
    this.south.add(sm);
    scene.add(this.north, this.south);
    // 遮断機（橋の両端）と赤い警報灯
    this.lampOn = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    this.lampOff = new THREE.MeshBasicMaterial({ color: 0x3a0d0a });
    this.arms = [];
    this.lamps = [];
    const armGeo = new THREE.BoxGeometry(15, 0.22, 0.22);
    const armMat = new THREE.MeshLambertMaterial({ color: 0xffd400 });
    const postGeo = new THREE.BoxGeometry(0.4, 1.6, 0.4);
    const postMat = new THREE.MeshLambertMaterial({ color: 0x777a7e });
    for (const [z, side] of [[BRIDGE.gateN, 1], [BRIDGE.gateS, -1]]) {
      const px = side > 0 ? BRIDGE.x1 + 1 : BRIDGE.x0 - 1;
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, 0.8, z);
      scene.add(post);
      const pivot = new THREE.Group();
      pivot.position.set(px, 1.25, z);
      const arm = new THREE.Mesh(armGeo, armMat);
      arm.position.x = -side * 7.5;
      pivot.add(arm);
      scene.add(pivot);
      this.arms.push({ pivot, side });
      for (const dx of [-0.35, 0.35]) {
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), this.lampOff);
        lamp.position.set(px + dx, 2.2, z);
        scene.add(lamp);
        this.lamps.push(lamp);
      }
    }
    this.blink = 0;
    this._apply();
  }

  /** 運行開始時：下りた状態から（firstIn 秒後に勝手に上がる。Infinity なら raise() を呼ぶまで上がらない） */
  reset(firstIn = Infinity) {
    this.phase = 'down';
    this.timer = firstIn;
    this.angle = 0;
    this.gate = 0;
    this._apply();
  }

  /** 鐘を鳴らして橋を上げる */
  raise() {
    if (this.phase !== 'down') return;
    this.phase = 'warn';
    this.timer = PHASES[0][1];
  }

  /** すぐ下ろしはじめる（川に落ちたバスを待たせないように）。今の角度から下りる */
  lowerNow() {
    if (this.phase === 'down' || this.phase === 'lower') return;
    const M = BRIDGE.maxAngle;
    this.phase = 'lower';
    this.timer = PHASES[3][1] * Math.max(0.05, this.angle / M);
  }

  /** 遮断機が下りている（または下りつつある）か */
  get closed() {
    return this.phase !== 'down';
  }

  update(dt) {
    this.timer -= dt;
    if (this.timer <= 0) {
      const i = PHASES.findIndex(([p]) => p === this.phase);
      if (this.phase === 'down') {
        this.phase = 'warn';
        this.timer = PHASES[0][1];
      } else if (i < PHASES.length - 1) {
        this.phase = PHASES[i + 1][0];
        this.timer = PHASES[i + 1][1];
      } else {
        this.phase = 'down';
        this.timer = this.auto ? this.period * (0.8 + Math.random() * 0.4) : Infinity;
      }
    }
    const M = BRIDGE.maxAngle;
    if (this.phase === 'rise') this.angle = M * (1 - this.timer / PHASES[1][1]);
    else if (this.phase === 'up') this.angle = M;
    else if (this.phase === 'lower') this.angle = M * (this.timer / PHASES[3][1]);
    else this.angle = 0;
    this.blink += dt;
    this._apply();
  }

  _apply() {
    this.north.rotation.x = -this.angle;
    this.south.rotation.x = this.angle;
    // 遮断機：鳴っている間は下りる
    const down = this.closed ? 1 : 0;
    this.gate = (this.gate || 0) + (down - (this.gate || 0)) * 0.12;
    for (const a of this.arms) a.pivot.rotation.z = -a.side * (1 - this.gate) * (Math.PI / 2) * 0.95;
    const on = this.closed && Math.floor(this.blink * 2.4) % 2 === 0;
    this.lamps.forEach((l, k) => (l.material = this.closed && (k % 2 === 0) === on ? this.lampOn : this.lampOff));
  }

  /** 橋の上の地面の高さ（動く部分の外なら null）。隙間は -10 */
  heightAt(x, z) {
    if (x < BRIDGE.x0 - 0.5 || x > BRIDGE.x1 + 0.5 || z < BRIDGE.z0 || z > BRIDGE.z1) return null;
    if (this.angle <= 0.001) return 0;
    const L = BRIDGE.leaf, t = Math.tan(this.angle), c = Math.cos(this.angle);
    if (z <= BRIDGE.z0 + L * c) return (z - BRIDGE.z0) * t;
    if (z >= BRIDGE.z1 - L * c) return (BRIDGE.z1 - z) * t;
    // すき間：タイヤがまたげるほど狭ければ橋桁の先端の高さ。広ければ川へ（-10）
    if (BRIDGE.z1 - BRIDGE.z0 - 2 * L * c < 1.6) return L * Math.sin(this.angle);
    return -10;
  }

  /** 車が遮断機の手前で止まるべき距離（止まらなくてよければ Infinity）。向き h はバス・車と同じ */
  shouldStop(x, z, h) {
    if (!this.closed || x < BRIDGE.x0 - 2 || x > BRIDGE.x1 + 2) return Infinity;
    const fz = Math.cos(h);
    if (fz > 0.7 && z < BRIDGE.gateN + 1) return BRIDGE.gateN - 1 - z;
    if (fz < -0.7 && z > BRIDGE.gateS - 1) return z - (BRIDGE.gateS + 1);
    return Infinity;
  }

  /** 鐘の聞こえる距離（鳴っていなければ Infinity） */
  bellDist(x, z) {
    if (!this.closed) return Infinity;
    return Math.hypot(x - (BRIDGE.x0 + BRIDGE.x1) / 2, z - (BRIDGE.z0 + BRIDGE.z1) / 2);
  }
}

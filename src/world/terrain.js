// 地面の高さ（ジャンプ台・跳ね橋・峠の坂）。ふだんの道路は 0m。
import { mountainGround } from './mountain.js';
// バス・カメラ・演出はここから高さを読む。跳ね橋は動くので、毎回 drawbridge の状態を見る。

/**
 * ジャンプ台：start から dir の向きに up m かけて h m まで上がり、down m で下がる（山形なので、どちら向きから走っても飛べる）。
 * 路線バスの順路（大通り）には置かず、近道の路地や駅前広場に置く。
 */
export const RAMPS = [
  // 工場裏の工事路地（北向き）：コーンを飛び越えて近道
  { x: 46.5 * 8, z: 210, dir: [0, -1], up: 5, down: 5, wid: 4.4, h: 1.6, name: '工場裏のジャンプ台' },
  // 団地の抜け道（東向き）
  { x: 86, z: 48.5 * 8, dir: [1, 0], up: 5, down: 5, wid: 4.4, h: 1.6, name: '団地のジャンプ台' },
  // 駅前広場（東向き）：大ジャンプ
  { x: 338, z: 362, dir: [1, 0], up: 7, down: 7, wid: 5.5, h: 2.8, name: '駅前の大ジャンプ台' },
];

/** ジャンプ台の高さ（どのジャンプ台の上でもなければ 0） */
export function rampHeight(x, z) {
  let best = 0;
  for (const r of RAMPS) {
    const dx = x - r.x, dz = z - r.z;
    const along = dx * r.dir[0] + dz * r.dir[1];
    if (along < 0 || along > r.up + r.down) continue;
    const lat = Math.abs(-dx * r.dir[1] + dz * r.dir[0]);
    if (lat > r.wid / 2) continue;
    const h = along <= r.up ? (r.h * along) / r.up : r.h * (1 - (along - r.up) / r.down);
    if (h > best) best = h;
  }
  return best;
}

/** 近くにジャンプ台があるか（小物を置かないため） */
export function nearRamp(x, z, margin = 3) {
  for (const r of RAMPS) {
    const dx = x - r.x, dz = z - r.z;
    const along = dx * r.dir[0] + dz * r.dir[1];
    const lat = Math.abs(-dx * r.dir[1] + dz * r.dir[0]);
    if (along > -margin && along < r.up + r.down + margin && lat < r.wid / 2 + margin) return true;
  }
  return false;
}

let bridge = null;
let extra = null;
/** 跳ね橋（動く地面）を登録 */
export function setDrawbridge(b) {
  bridge = b;
}
/** 峠などの地形の高さ関数を登録（なければ平地） */
export function setTerrain(fn) {
  extra = fn;
}

/** (x, z) の地面の高さ。跳ね橋の隙間は -10（川へ落ちる） */
export function groundAt(x, z) {
  if (bridge) {
    const b = bridge.heightAt(x, z);
    if (b !== null) return b;
  }
  // 峠（街の東）
  if (x > 440) {
    const m = mountainGround(x, z);
    if (m !== null) return m;
  }
  const base = extra ? extra(x, z) : 0;
  return base + rampHeight(x, z);
}

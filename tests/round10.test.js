// 踏切の一時停止ルールとパトカー（見張り・追跡中も踏切で止まる・時刻表・実績）
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ROUTES } from '../src/game/routes.js';
import { legPath, legTime, legSeconds, railCrossings } from '../src/game/stops.js';
import { RULES, POLICE } from '../src/config.js';
import { achievementsForResult, ACHIEVEMENTS } from '../src/game/achievements.js';
import { HINTS, RAMPAGE_HINTS } from '../src/game/hints.js';

// 看板や赤色灯の光は canvas に描くので、テストでは何もしない canvas で代用する
const ctx = new Proxy(function () {}, {
  get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : ctx),
  set: () => true,
  apply: () => ctx,
});
globalThis.document = globalThis.document || { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
const { Railway, STOP_LINE, crossingStopLimit } = await import('../src/entities/railway.js');
const { Police } = await import('../src/entities/police.js');

// B 通り（x 160〜176）の踏切だけの鉄道
function railway() {
  return new Railway(new THREE.Scene(), [{ x0: 160, x1: 176, x: 168, alley: false }]);
}

test('踏切に向かって走っているときだけ、停止線までの距離がわかる', () => {
  const rw = railway();
  const s = rw.approach(172, 330, 0); // 北から南へ
  assert.ok(s);
  assert.equal(s.dir, 1);
  assert.ok(Math.abs(s.dist - (STOP_LINE.north - 330)) < 1e-9);
  const n = rw.approach(164, 440, Math.PI); // 南から北へ
  assert.ok(n);
  assert.equal(n.dir, -1);
  assert.ok(Math.abs(n.dist - (440 - STOP_LINE.south)) < 1e-9);
  assert.notEqual(s.key, n.key);
  assert.equal(rw.keyFor(rw.crossings[0], 1), s.key);
  assert.equal(rw.approach(172, 330, Math.PI / 2), null, '横向き');
  assert.equal(rw.approach(172, 300, 0), null, '70m より遠い');
  assert.equal(rw.approach(172, 330, Math.PI), null, '踏切から離れていく');
  assert.equal(rw.approach(120, 330, 0), null, '踏切のない道');
});

test('車は停止線の手前で一度止まり、少し待ってから渡る（同じ踏切で二度は止まらない）', () => {
  const rw = railway();
  const car = { x: 172, z: 300, v: 11 };
  const half = 2.3, dt = 1 / 30;
  let stopAt = null, stillT = 0, passed = false, stops = 0, wasStill = false;
  for (let i = 0; i < 30 * 20; i++) {
    const lim = crossingStopLimit(car, rw.approach(car.x, car.z, 0), half, car.v, dt, 4, 0.7);
    const want = Math.min(11, lim);
    car.v = want > car.v ? Math.min(want, car.v + 3 * dt) : Math.max(want, car.v - 8 * dt);
    car.z += car.v * dt;
    const front = STOP_LINE.north - (car.z + half);
    if (car.v < 0.35 && front > -3 && front < 6) {
      if (!wasStill) stops++;
      wasStill = true;
      stillT += dt;
      stopAt = stopAt ?? front;
    } else wasStill = false;
    if (car.z > 420) {
      passed = true;
      break;
    }
  }
  assert.ok(passed, '渡りきる');
  assert.equal(stops, 1, '止まるのは 1 回');
  assert.ok(stopAt > -0.5 && stopAt < 5, `停止線の手前で止まる（${stopAt?.toFixed(2)}m）`);
  assert.ok(stillT >= 0.6, `止まっている ${stillT.toFixed(2)} 秒`);
});

test('停止線を越えたところから走りはじめた車は止まらない', () => {
  const rw = railway();
  const car = {};
  const a = rw.approach(172, STOP_LINE.north + 1, 0);
  assert.ok(a);
  assert.equal(crossingStopLimit(car, a, 2.3, 8, 1 / 30), Infinity);
});

test('見張りのパトカーは、バスが横を通り過ぎてから路肩を出て追いかける', () => {
  const P = new Police(new THREE.Scene());
  P.watch(174.8, 424, 0, 160);
  assert.equal(P.state, 'watch');
  assert.equal(P.proxy.solid, true);
  P.start(P.x, P.z, P.h, 0);
  assert.equal(P.state, 'chase');
  const bus = { x: 172, z: 400, h: 0, speed: 9 };
  let movedAt = null;
  for (let i = 0; i < 30 * 6; i++) {
    bus.z += bus.speed / 30;
    P.update(1 / 30, bus, 17, null, false);
    if (movedAt == null && Math.hypot(P.x - 174.8, P.z - 424) > 0.3) movedAt = bus.z;
  }
  assert.ok(movedAt != null, '追いかけはじめる');
  assert.ok(movedAt > 424 + 8, `バスが通り過ぎてから動く（バス z=${movedAt.toFixed(1)}）`);
});

test('追いかけているパトカーも、踏切の手前で一度止まる', () => {
  const P = new Police(new THREE.Scene());
  P.rail = railway();
  P.start(172, 330, 0, 14);
  const bus = { x: 172, z: 470, h: 0, speed: 10 };
  let minV = Infinity, crossed = false;
  for (let i = 0; i < 30 * 15; i++) {
    P.update(1 / 30, bus, 19.5, null, false);
    const front = STOP_LINE.north - (P.z + 2.4);
    if (front > -1 && front < 6) minV = Math.min(minV, P.speed);
    if (P.z > 420) {
      crossed = true;
      break;
    }
  }
  assert.ok(minV < 0.35, `停止線で止まる（最低 ${minV.toFixed(2)}m/s）`);
  assert.ok(crossed, '止まったあとは渡って追いかける');
});

test('時刻表には踏切 1 か所ごとに一時停止のぶんが入っている', () => {
  const R = ROUTES.main;
  let n = 0;
  R.stops.forEach((s, i) => {
    const p = legPath(R.stops[i - 1], s, null, false, R.start);
    const k = railCrossings(p);
    n += k;
    const extra = legSeconds(p, s, 1) - legTime(p, 1) - (s.terminal ? RULES.terminalExtraSec : 0);
    assert.ok(Math.abs(extra - k * (RULES.crossingSlackSec + RULES.crossingStopSec)) < 1e-9, s.name);
  });
  assert.equal(n, 4, '本線は踏切を 4 回渡る');
  assert.ok(RULES.crossingStopSec >= 3);
});

test('見張りがいなければ、1 回の一時停止違反だけではパトカーは来ない（★1 は手配度 30）', () => {
  assert.ok(POLICE.noStop < 30);
  assert.ok(POLICE.stopFine > 0 && POLICE.watchChance > 0 && POLICE.watchChance < 1);
  assert.ok(POLICE.reportChance > 0 && POLICE.reportChance < 0.5);
});

test('実績「安全確認ヨシ！」：踏切 2 か所以上ですべて一時停止。違反があると「無事故無違反」も取れない', () => {
  assert.ok(ACHIEVEMENTS.some((a) => a.id === 'safety'));
  const base = { reason: 'clear', mode: 'normal', allStopsBonus: 0, stops: [], damage: 0, other: 0, rank: 'B', fare: 0, counts: { guardrail: 0, car: 0 } };
  const good = achievementsForResult({ ...base, crossOk: 4, crossSkips: 0 });
  assert.ok(good.includes('safety') && good.includes('clean'));
  const bad = achievementsForResult({ ...base, crossOk: 3, crossSkips: 1 });
  assert.ok(!bad.includes('safety') && !bad.includes('clean'));
  assert.ok(!achievementsForResult({ ...base, crossOk: 1, crossSkips: 0 }).includes('safety'));
});

test('踏切のヒントは一時停止のルールを説明し、暴走モードでは出さない', () => {
  assert.match(HINTS.crossStop, /一時停止/);
  assert.match(HINTS.police, /踏切/);
  assert.equal(RAMPAGE_HINTS.crossStop, null);
});

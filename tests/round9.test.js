// はじめて遊ぶ人のための調整：序盤のハプニングを遅らせる・出発地点・跳ね橋の即下ろし・ブレーキの効き・暴走モードのヒント
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ROUTES } from '../src/game/routes.js';
import { createStops, legPath } from '../src/game/stops.js';
import { eventStart, planHurry, planRivals, planSpecials } from '../src/game/happenings.js';
import { seededRandom } from '../src/game/modes.js';
import { HINTS, RAMPAGE_HINTS } from '../src/game/hints.js';
import { TILE } from '../src/world/map.js';

// バスの見た目（看板の文字など）は canvas に描くので、テストでは何もしない canvas で代用する
const ctx = new Proxy(function () {}, {
  get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : ctx),
  set: () => true,
  apply: () => ctx,
});
globalThis.document = globalThis.document || { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
const { Bus } = await import('../src/entities/bus.js');
const { Drawbridge, BRIDGE } = await import('../src/entities/drawbridge.js');

test('最初のいくつかの停留所ではハプニングが起きない（本線は 3 つ、10 停留所の路線は 2 つ）', () => {
  for (const id of ['main', 'night', 'touge']) {
    const R = ROUTES[id];
    const stops = createStops(R.stops, R.start, R.scheduleMul);
    const first = eventStart(stops);
    assert.equal(first, stops.length >= 12 ? 3 : 2, id);
    for (let seed = 1; seed <= 30; seed++) {
      const rnd = seededRandom(seed);
      const hs = planHurry(stops, rnd, 3);
      const rv = planRivals(stops, rnd, 2);
      const sp = planSpecials(stops, rnd, { vip: 1, school: 1, thrill: 1 }, hs.map((h) => h.from));
      assert.equal(hs.length, 3, `${id} seed ${seed}: 急ぎの客 ${hs.length}`);
      assert.equal(rv.length, 2, `${id} seed ${seed}: ライバル ${rv.length}`);
      for (const i of [...hs.map((h) => h.from), ...rv, ...sp.map((s) => s.from)]) assert.ok(i >= first, `${id} seed ${seed}: ${i} 番目で発生`);
      for (const h of hs) assert.ok(h.to < stops.length - 1);
    }
  }
});

test('出発地点から最初の停留所まで 50m 以上ある（ブレーキの練習ができる）', () => {
  for (const id of ['main', 'night', 'touge']) {
    const R = ROUTES[id];
    const p = legPath(null, R.stops[0], null, false, R.start);
    assert.ok(p, id);
    assert.ok(p.tiles * TILE >= 48, `${id}: ${p.tiles * TILE}m`);
  }
});

test('川に落ちたら跳ね橋はすぐ下りはじめる（いまの角度から、なめらかに）', () => {
  const br = new Drawbridge(new THREE.Scene());
  br.reset();
  br.raise();
  let t = 0;
  while (br.phase !== 'up' && t < 30) {
    br.update(0.05);
    t += 0.05;
  }
  assert.equal(br.phase, 'up');
  assert.ok(br.heightAt((BRIDGE.x0 + BRIDGE.x1) / 2, (BRIDGE.z0 + BRIDGE.z1) / 2) < -1.6, '上がりきるとすき間は川');
  br.lowerNow();
  assert.equal(br.phase, 'lower');
  br.update(0.01);
  assert.ok(Math.abs(br.angle - BRIDGE.maxAngle) < 0.01, `角度が飛ばない ${br.angle}`);
  t = 0;
  while (br.phase !== 'down' && t < 30) {
    br.update(0.05);
    t += 0.05;
  }
  assert.ok(t <= 5.2, `下りきるまで ${t.toFixed(1)} 秒`);
  assert.equal(br.heightAt((BRIDGE.x0 + BRIDGE.x1) / 2, (BRIDGE.z0 + BRIDGE.z1) / 2), 0);

  // 上がりかけで呼んでも、その角度から下りる
  br.raise();
  while (br.phase !== 'rise') br.update(0.05);
  for (let k = 0; k < 40; k++) br.update(0.05);
  const a = br.angle;
  assert.ok(a > 0.1 && a < BRIDGE.maxAngle);
  br.lowerNow();
  br.update(0.01);
  assert.ok(Math.abs(br.angle - a) < 0.02, `${a} → ${br.angle}`);
  // 下りている途中・下りているときは何もしない
  const timer = br.timer;
  br.lowerNow();
  assert.equal(br.timer, timer);
});

test('ブレーキは踏みはじめから半分近く効き、長く踏むほど強くなる', () => {
  const env = { staticHash: null, cars: [], props: null, boxes: [], t: 0 };
  const bus = new Bus(new THREE.Scene());
  bus._collide = () => {};
  bus.reset(0, 0, Math.PI / 2);
  for (let t = 0; t < 6; t += 1 / 120) bus.step(1 / 120, { throttle: true, brake: false, steer: 0, handbrake: false }, env);
  const decel = [];
  for (let t = 0; t < 1.2; t += 1 / 120) {
    const v = bus.speed;
    bus.step(1 / 120, { throttle: false, brake: true, steer: 0, handbrake: false }, env);
    decel.push((v - bus.speed) * 120);
  }
  const early = decel[3], late = decel[100];
  assert.ok(early > 5, `踏みはじめ ${early.toFixed(1)}m/s²`);
  assert.ok(late > early * 1.6, `長く踏むと ${late.toFixed(1)}m/s²（はじめ ${early.toFixed(1)}）`);
});

test('暴走モードでは停留所のヒントを出さず、暴走モード用の説明に差し替える', () => {
  for (const [id, to] of Object.entries(RAMPAGE_HINTS)) {
    assert.ok(id in HINTS, id);
    if (to) assert.ok(HINTS[to], `${id} → ${to}`);
  }
  assert.equal(RAMPAGE_HINTS.stopZone, null);
  assert.equal(RAMPAGE_HINTS.pita, null);
  assert.match(HINTS[RAMPAGE_HINTS.police], /破壊点 2 倍/);
  assert.match(HINTS[RAMPAGE_HINTS.start], /コンボ/);
});

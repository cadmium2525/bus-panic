// バスの走り（限界突破ブースト・ドリフト）の確認
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// バスの見た目（看板の文字など）は canvas に描くので、テストでは何もしない canvas で代用する
const ctx = new Proxy(function () {}, {
  get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : ctx),
  set: () => true,
  apply: () => ctx,
});
globalThis.document = globalThis.document || { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
const { Bus } = await import('../src/entities/bus.js');

const env = { staticHash: null, cars: [], props: null, boxes: [], t: 0 };
// 走りそのものを見るので、建物との当たり判定は切る
function newBus() {
  const bus = new Bus(new THREE.Scene());
  bus._collide = () => {};
  return bus;
}
function run(bus, input, sec, each) {
  for (let t = 0; t < sec; t += 1 / 120) {
    bus.step(1 / 120, input, env);
    each && each(bus);
  }
}

test('ふだんの最高速は 80km/h 前後、限界突破で 110km/h を超える', () => {
  const bus = newBus();
  bus.reset(0, 0, Math.PI / 2);
  run(bus, { throttle: true, brake: false, steer: 0, handbrake: false }, 20);
  const normal = bus.speed * 3.6;
  assert.ok(normal > 76 && normal < 92, `ふだん ${normal.toFixed(1)}km/h`);
  bus.boosting = true;
  run(bus, { throttle: true, brake: false, steer: 0, handbrake: false }, 4);
  assert.ok(bus.speed * 3.6 > 110, `限界突破 ${(bus.speed * 3.6).toFixed(1)}km/h`);
});

test('サイドブレーキで車体が大きく横を向き、放してもアクセルとハンドルで滑り続ける', () => {
  const bus = newBus();
  bus.reset(0, 0, Math.PI / 2);
  bus.vx = 16;
  let maxSlip = 0, driftSec = 0;
  const slipDeg = (b) => {
    let d = Math.atan2(b.vx, b.vz) - b.h;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return Math.abs(d) * 57.3;
  };
  run(bus, { throttle: true, brake: false, steer: -1, handbrake: true }, 0.6, (b) => (maxSlip = Math.max(maxSlip, slipDeg(b))));
  run(bus, { throttle: true, brake: false, steer: -1, handbrake: false }, 1.2, (b) => {
    maxSlip = Math.max(maxSlip, slipDeg(b));
    if (b.drifting) driftSec += 1 / 120;
  });
  assert.ok(maxSlip > 35, `横滑りの角度 ${maxSlip.toFixed(0)}°`);
  assert.ok(driftSec > 0.6, `放してからのドリフト ${driftSec.toFixed(2)} 秒`);
});

test('ふつうに曲がるときは横滑りしない（ドリフトはサイドブレーキのときだけ）', () => {
  const bus = newBus();
  bus.reset(0, 0, Math.PI / 2);
  bus.vx = 10;
  let maxSlip = 0;
  run(bus, { throttle: true, brake: false, steer: 1, handbrake: false }, 1.5, (b) => (maxSlip = Math.max(maxSlip, b.slip)));
  assert.ok(maxSlip < 0.5, `横滑り ${maxSlip.toFixed(2)}m/s`);
  assert.equal(bus.drifting, false);
});

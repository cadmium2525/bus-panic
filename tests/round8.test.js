// 峠の時刻表（坂の分）・ライバルの停車位置・罰金の数え方・挑戦状のスコア記録
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES } from '../src/game/routes.js';
import { createStops, legClimb, legPath, legTime } from '../src/game/stops.js';
import { beyondStop } from '../src/game/happenings.js';
import { PenaltyLedger } from '../src/game/rules.js';
import { encodeChallenge, decodeChallenge, thinGhost } from '../src/game/challenge.js';

test('峠線の時刻表は上り坂の区間に余裕があり、街の区間は坂なし', () => {
  const R = ROUTES.touge;
  const defs = R.stops;
  let up = 0, flat = 0;
  for (let i = 1; i < defs.length; i++) {
    const p = legPath(defs[i - 1], defs[i], null, false, R.start);
    const c = legClimb(p);
    if (c.up > 5) {
      up++;
      // 坂の分だけ、平地として見積もるより長い
      assert.ok(legTime(p, 1) > legTime({ ...p, path: [] }, 1), `${defs[i].name}`);
    } else flat++;
  }
  assert.ok(up >= 2, `上りの区間 ${up}`);
  assert.ok(flat >= 1);
  // 本線は坂がない
  const M = ROUTES.main;
  for (let i = 1; i < M.stops.length; i++) {
    const c = legClimb(legPath(M.stops[i - 1], M.stops[i], null, false, M.start));
    assert.equal(c.up + c.down, 0, M.stops[i].name);
  }
});

test('上級路線は時刻表が少しきつい（想定速度 ×1.06）', () => {
  const R = ROUTES.night;
  const easy = createStops(R.stops, R.start, 1);
  const hard = createStops(R.stops, R.start, R.scheduleMul);
  const last = R.stops.length - 1;
  assert.ok(R.scheduleMul > 1);
  assert.ok(hard[last].scheduled < easy[last].scheduled);
  assert.ok(hard[last].scheduled > easy[last].scheduled * 0.9);
  assert.ok(R.rankScale < 1 && ROUTES.touge.rankScale < 1 && ROUTES.main.rankScale === 1);
});

test('ライバルは停留所の箱の先に止まる（元の停留所は書き換えない）', () => {
  const stop = createStops(ROUTES.main.stops, ROUTES.main.start)[3];
  const g = beyondStop(stop, 14);
  const t = stop.travel;
  const along = (g.target.x - stop.target.x) * t.x + (g.target.z - stop.target.z) * t.z;
  assert.ok(Math.abs(along - 14) < 1e-9);
  assert.equal(g.zone.cx, g.target.x);
  assert.equal(g.zone.cz, g.target.z);
  // 自分のバスの停車枠と重ならない
  const sep = Math.abs((g.zone.cx - stop.zone.cx) * t.x + (g.zone.cz - stop.zone.cz) * t.z);
  const half = t.x ? stop.zone.hx : stop.zone.hz;
  assert.ok(sep > half, `sep ${sep} half ${half}`);
  assert.equal(g.name, stop.name);
  assert.notEqual(stop.target, g.target);
});

test('罰金の件数は 0 円で済んだもの（同じ柵の続きなど）を数えない', () => {
  const L = new PenaltyLedger();
  L.charge('cone-1', 'cone', 200, 'コーン');
  L.charge('cone-2', 'cone', 0, 'コーン（続き）');
  L.chargeEvent('cone', 200, 'コーン');
  assert.equal(L.count('cone'), 3);
  assert.equal(L.count('cone', true), 2);
  assert.equal(L.count('sign', true), 0);
});

test('挑戦状は停留所ごとのスコアも運ぶ（道中のスコア差表示）', async () => {
  const data = [];
  for (let i = 0; i < 400; i++) data.push(Math.round((100 + i) * 10), 400, 0);
  const meta = { r: 'night', m: 'normal', s: 42, w: 'night', sc: 60000, rk: 'A', t: 300, a: [10, 25.5, null], p: [500, 4250, null] };
  const ch = await decodeChallenge(await encodeChallenge(meta, thinGhost(data)));
  assert.deepEqual(ch.p, meta.p);
  assert.deepEqual(ch.a, meta.a);
});

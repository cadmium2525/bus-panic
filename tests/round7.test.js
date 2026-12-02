// ジャンプ台・跳ね橋・峠・天気・路線・ゴースト対戦の確認
import test from 'node:test';
import assert from 'node:assert/strict';
import { RAMPS, rampHeight } from '../src/world/terrain.js';
import { passHeight, PASS_LENGTH, mountainGround, nearestOnPass } from '../src/world/mountain.js';
import { pickWeather, weatherGrip, WEATHERS } from '../src/world/atmosphere.js';
import { ROUTES } from '../src/game/routes.js';
import { departDir, TRAVEL, createStops } from '../src/game/stops.js';
import { drivePath, tileAt, isDrivableType, laneCheck } from '../src/world/map.js';
import { seededRandom } from '../src/game/modes.js';
import { encodeChallenge, decodeChallenge, thinGhost, challengeGhost } from '../src/game/challenge.js';

test('ジャンプ台は山形で、どちら向きから走っても上って下りる', () => {
  for (const r of RAMPS) {
    const at = (a) => rampHeight(r.x + r.dir[0] * a, r.z + r.dir[1] * a);
    assert.equal(at(-1), 0);
    assert.ok(Math.abs(at(r.up) - r.h) < 1e-6, r.name);
    assert.ok(at(r.up / 2) > 0 && at(r.up + r.down / 2) > 0);
    assert.equal(at(r.up + r.down + 1), 0);
    // 道の上にある
    assert.ok(isDrivableType(tileAt(Math.floor(r.x / 8), Math.floor(r.z / 8))), r.name);
  }
});

test('峠道はなめらかに上って下り、坂は急すぎない（頂上で飛び出さない）', () => {
  let maxH = 0, maxSlope = 0, maxCurve = 0;
  for (let s = 1; s < PASS_LENGTH - 1; s += 1) {
    maxH = Math.max(maxH, passHeight(s));
    const sl = Math.abs(passHeight(s + 0.5) - passHeight(s - 0.5));
    maxSlope = Math.max(maxSlope, sl);
    maxCurve = Math.max(maxCurve, Math.abs(passHeight(s + 1) - 2 * passHeight(s) + passHeight(s - 1)));
  }
  assert.ok(maxH > 30 && maxH < 40, `峠の高さ ${maxH}`);
  assert.ok(maxSlope < 0.2, `最大勾配 ${maxSlope}`);
  // 時速 90km で走っても、勾配の変化で飛び出さない（地面の上下の速さの変化 < 重力 × dt × 1.5）
  assert.ok(maxCurve * 25 * 25 * (1 / 60) < 20 * (1 / 60) * 1.5, `勾配の変化 ${maxCurve}`);
  assert.equal(passHeight(0), 0);
  assert.ok(passHeight(PASS_LENGTH) < 0.05);
  // 峠道の上ではバスの地面の高さ＝道の高さ
  const p = nearestOnPass(548, 128);
  assert.ok(p.d < 0.01);
  assert.ok(Math.abs(mountainGround(548, 128) - passHeight(p.s)) < 1e-6);
});

test('峠道も左側通行の車線がある（街の路地の車線には影響しない）', () => {
  assert.equal(laneCheck(66, 9, 1, 0), 'ok'); // W1 北側は東行き
  assert.equal(laneCheck(66, 10, -1, 0), 'ok'); // 南側は西行き
  assert.equal(laneCheck(66, 10, 1, 0), 'wrong');
  assert.equal(laneCheck(61, 12, 0, 1), 'ok'); // S2 東側は南行き
  // 街の中の 10 行目（路地）は今までどおり
  assert.equal(laneCheck(30, 10, 1, 0), 'free');
});

test('どの路線も、U ターンせず左側通行で停留所を順に回れる', () => {
  for (const R of Object.values(ROUTES)) {
    const defs = R.stops;
    assert.ok(defs[defs.length - 1].terminal, R.name);
    defs.forEach((s, i) => {
      const prev = defs[i - 1];
      const from = prev ? { c: prev.c, r: prev.r } : { c: R.start.c, r: R.start.r };
      const p = drivePath(from, { c: s.c, r: s.r }, { startDir: departDir(prev, R.start), endDir: s.terminal ? null : TRAVEL[s.curb] });
      assert.ok(p, `${R.name} ${i} ${s.name}`);
      assert.equal(p.wrong, 0, `${R.name} ${s.name} 逆走なし`);
    });
    const st = createStops(defs, R.start);
    for (let i = 1; i < st.length; i++) assert.ok(st[i].scheduled > st[i - 1].scheduled);
  }
});

test('天気：雨は滑りやすく、くじは晴れが多い', () => {
  assert.ok(weatherGrip('rain').grip < 1 && weatherGrip('nightrain').grip < 1);
  assert.equal(weatherGrip('day').grip, 1);
  const rnd = seededRandom(7);
  const n = {};
  for (let i = 0; i < 2000; i++) {
    const w = pickWeather(rnd);
    assert.ok(WEATHERS[w]);
    n[w] = (n[w] || 0) + 1;
  }
  assert.ok(n.day > n.rain && n.day > n.night && n.nightrain > 0);
});

test('ゴースト対戦の挑戦状は URL に入れて元に戻せる', async () => {
  const data = [];
  for (let i = 0; i < 4000; i++) data.push(Math.round((100 + i * 0.9) * 10), Math.round((40 + Math.sin(i / 50) * 30) * 10), 0);
  const meta = { r: 'touge', m: 'normal', s: 123456789, w: 'rain', sc: 54321, rk: 'A', t: 400.5, a: [10.1, null, 33] };
  const code = await encodeChallenge(meta, thinGhost(data));
  assert.match(code, /^[zr][A-Za-z0-9_-]+$/);
  assert.ok(code.length < 4000, `長さ ${code.length}`);
  const ch = await decodeChallenge(code);
  assert.equal(ch.s, meta.s);
  assert.equal(ch.r, 'touge');
  assert.deepEqual(ch.a, meta.a);
  assert.equal(ch.pts.length, Math.ceil(4000 / 5));
  assert.ok(Math.abs(ch.pts[10][0] - (100 + 50 * 0.9)) <= 0.25);
  const g = challengeGhost(ch);
  assert.equal(g.d.length, ch.pts.length * 3);
  assert.equal(await decodeChallenge('zzzz'), null);
});

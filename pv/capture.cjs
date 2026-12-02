// PV 用のゲーム映像を撮影する（ゲームを 1 コマずつ進めて画面を保存 → ffmpeg で MP4 に）
//   npx vite preview --port 4173 &   （先に npm run build）
//   node pv/capture.cjs [shot名 ...]
// 出力: pv/build/media/<shot>.mp4 と <shot>.json（その映像の中で鳴った効果音の時刻）
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const FPS = 30;
// PREVIEW=1 なら低解像度で 10 コマごとに保存するだけ（カメラ位置の試し撮り）
const PREVIEW = !!process.env.PREVIEW;
const OUT = path.join(__dirname, 'build', 'media');
const TMP = path.join(__dirname, 'build', 'frames');
fs.mkdirSync(OUT, { recursive: true });

// HUD の見せ方: full（そのまま）/ clean（パネルを隠し、罰金表示や吹き出しは残す）/ none（すべて隠す）
const SHOTS = {
  // 限界突破で車の列に突っ込み、玉突きで吹っ飛ばす（つかみ）
  crash: {
    q: 'weather=day',
    sec: 3.8, hud: 'clean',
    setup: `
      const T = g.traffic;
      const na = T.nodes.find((n) => n.r === 27 && n.c === 3), nb = T.nodes.find((n) => n.r === 27 && n.c === 20);
      const line = T._lineFor(na, nb);
      const cars = [T.cars.find((c) => c.type === 'sedan'), T.cars.find((c) => c.type === 'kei'), T.cars.find((c) => c.type === 'taxi'), T.cars.find((c) => c.type === 'van')].filter(Boolean);
      cars.forEach((car, k) => {
        Object.assign(car, { from: na, to: nb, pieces: [line], piece: 0, dist: 74 + k * 5.6, cruise: 0, speed: 0, state: 'drive', solid: true });
        T._place(car);
        if (k === 3) { car.dist = 80; T._place(car); car.z += 3.6; T._circles(car); }
        car.px = car.x; car.pz = car.z; car.ph = car.h;
      });
      const c0 = cars[0];
      for (const o of T.cars) if (!cars.includes(o)) T.spawn(o, { x: c0.x, z: c0.z, r: 120 });
      const fx = Math.sin(c0.h), fz = Math.cos(c0.h);
      g.bus.reset(c0.x - fx * 56, c0.z - fz * 56, c0.h);
      g.bus.vx = fx * 29; g.bus.vz = fz * 29;
      run.boost = 1; run.onboard = 24; g.bus.setOnboard(24, 60);
      // 衝突地点の先（川側の車線）から見返す固定カメラ。車とバスがこちらへ吹っ飛んでくる
      g.camOverride = { pos: [c0.x + fx * 24, 2.0, c0.z + 7.5], look: [c0.x - fx * 2, 2.4, c0.z - 0.5], fov: 27 };
      keys.add('KeyW'); keys.add('ShiftLeft');
    `,
  },
  // 限界突破で 120km/h（マフラーの炎・スピード線）。川沿いの道を東へ
  boost: {
    sec: 4.2, hud: 'speed',
    setup: `
      const T = g.traffic;
      for (const o of T.cars) T.spawn(o, { x: 120, z: 222, r: 140 });
      // 対向車線に車を 2 台（すれ違う）
      const na = T.nodes.find((n) => n.r === 27 && n.c === 3), nb = T.nodes.find((n) => n.r === 27 && n.c === 20);
      const back = T._lineFor(nb, na);
      [T.cars.find((c) => c.type === 'truck'), T.cars.find((c) => c.type === 'sedan')].filter(Boolean).forEach((car, k) => {
        Object.assign(car, { from: nb, to: na, pieces: [back], piece: 0, dist: k ? 14 : 66, cruise: 11, speed: 11, state: 'drive', solid: true });
        T._place(car); car.px = car.x; car.pz = car.z; car.ph = car.h;
      });
      g.bus.reset(36, 221, Math.PI / 2); g.bus.vx = 27;
      run.boost = 1; run.onboard = 30; g.bus.setOnboard(30, 60);
      g.camOverride = { yaw: -22, dist: 10.5, height: 2.3, lookAhead: 16, lookY: 1.6, fov: 66 };
      keys.add('KeyW'); keys.add('ShiftLeft');
    `,
  },
  // 停留所にピタッと止めて定時コンボ → 乗車（銀座商店街。標準の自動運転で正確に止める）
  stop: {
    q: 'weather=day',
    sec: 8.5, hud: 'full', auto: 'on',
    setup: `
      run.stops[0].status = 'done'; run.next = 1; g._setMarker(g.stops[1]);
      const s = g.stops[1];
      run.t = s.scheduled - 9; run.onboard = 6; g.bus.setOnboard(6, 60);
      run.combo = 4; run.maxCombo = 4;
      g.bus.reset(s.target.x - s.travel.x * 46, s.target.z - s.travel.z * 46, Math.atan2(s.travel.x, s.travel.z));
      g.bus.vx = s.travel.x * 11; g.bus.vz = s.travel.z * 11;
    `,
  },
  // 遅れると待ち客が帰っていく（市民病院前）
  leave: {
    sec: 4.0, hud: 'full',
    setup: `
      const K = 8, s = g.stops[K];
      for (let k = 0; k < K; k++) run.stops[k].status = 'done';
      run.next = K; g._setMarker(s);
      run.t = s.scheduled + 3; run.onboard = 30; g.bus.setOnboard(30, 60);
      g.bus.reset(s.target.x - s.travel.x * 40, s.target.z - s.travel.z * 40, Math.atan2(s.travel.x, s.travel.z));
      g.bus.vx = s.travel.x * 5; g.bus.vz = s.travel.z * 5;
      // 停留所の待ち客を斜め前から写す固定カメラ（少しずつ横に動く）
      const p = s.pole, cd = s.curbDir, tv = s.travel;
      g.camOverride = {
        pos: [p.x - cd.x * 9.5 - tv.x * 9, 2.4, p.z - cd.z * 9.5 - tv.z * 9],
        look: [p.x - tv.x + cd.x * 0.5, 1.1, p.z - tv.z + cd.z * 0.5],
        drift: [tv.x * 0.9, tv.z * 0.9], fov: 50,
      };
    `,
    frame: `
      if (f === 18) run.t += 30;
      if (f === 54) run.t += 20;
      if (f === 84) run.t += 10;
    `,
  },
  // 商店街の路地を蛇行して看板・植木鉢をなぎ倒す
  alley: {
    sec: 4.2, hud: 'full',
    setup: `
      g.bus.reset(12.5 * 8, 4.2 * 8, 0); g.bus.vz = 13;
      g.camOverride = { pos: [100, 5, 50], look: [100, 1.4, 34], fov: 52, follow: 20 };
      run.onboard = 20; g.bus.setOnboard(20, 60);
      keys.add('KeyW');
    `,
    frame: `
      // カメラは路地の中央線上でバスの 17m 先から見返す
      g.camOverride.pos = [100, 5.2, g.bus.z + 17];
      g.camOverride.look = [100, 1.3, g.bus.z - 1];
      const ph = Math.floor((f + 6) / 16) % 2;
      keys.delete('KeyA'); keys.delete('KeyD');
      if (f > 4) keys.add(ph ? 'KeyA' : 'KeyD');
    `,
  },
  // 川沿いのガードレールをなぎ倒して川へドボン（A 通りと B 通りの間の土手）
  river: {
    sec: 3.8, hud: 'clean',
    setup: `
      g.camOverride = { yaw: -128, dist: 18, height: 4.5, lookAhead: 4, fov: 52, follow: 3 };
      g.bus.reset(70, 225.5, Math.PI / 2 - 0.42);
      g.bus.vx = Math.sin(Math.PI / 2 - 0.42) * 18; g.bus.vz = Math.cos(Math.PI / 2 - 0.42) * 18;
      run.onboard = 28; g.bus.setOnboard(28, 60);
      keys.add('KeyW');
    `,
    frame: `if (f === 40) keys.add('KeyA'); if (f === 70) keys.delete('KeyA');`,
  },
  // 遮断機を突破して電車にはね飛ばされる（B 通りの踏切）
  train: {
    q: 'weather=day',
    sec: 5.2, hud: 'clean', hideBig: true,
    setup: `
      const R = g.railway;
      R.timer = 999;
      const t = R.trains.find((tr) => tr.dir === 1);
      // 電車の先頭が、バスが線路に着く頃に踏切へ来るように置く
      t.active = true; t.x = 167.2 - 21 * 1.9; t.mesh.visible = true; t.mesh.position.set(t.x, 0, t.z);
      R.update(0.01);
      for (const c of R.crossings) c.gate = c.warn ? 0.9 : 0;
      g.bus.reset(168.5, 386, 0); g.bus.vz = 9;
      run.onboard = 26; g.bus.setOnboard(26, 60);
      // 線路の脇（東側）から踏切を見る。電車がこちらへ迫ってきて、踏切に入ったバスをはね飛ばす
      g.camOverride = { pos: [214, 3.6, 403.6], look: [168, 2.0, 402.0], drift: [-1.2, 0], fov: 44 };
    `,
  },
  // 駅前ロータリーで大ドリフト（サイドブレーキ → 放してアクセルとハンドルで滑り続ける）
  drift: {
    sec: 4.0, hud: 'clean',
    setup: `
      g.camOverride = { yaw: -55, dist: 17, height: 9, lookAhead: 0, lookY: 0.5, fov: 55, follow: 3.5 };
      g.bus.reset(41.5 * 8, 45 * 8, Math.PI / 2); g.bus.vx = 16.5;
      run.onboard = 32; g.bus.setOnboard(32, 60);
      keys.add('KeyW');
    `,
    frame: `
      if (f === 6) { keys.add('Space'); keys.add('KeyA'); }
      if (f === 24) keys.delete('Space');
      if (f === 62) keys.delete('KeyA');
    `,
  },
  // 夜の繁華街：★★★のパトカーに追われながら限界突破で逃げる
  police: {
    sec: 4.4, hud: 'clean', hideBig: true, q: 'route=night&weather=night',
    setup: `
      const T = g.traffic;
      for (const o of T.cars) T.spawn(o, { x: 170, z: 140, r: 110 });
      g.bus.reset(96, 140, Math.PI / 2); g.bus.vx = 14;
      run.policeOn = true; run.heat = 95; run.stars = 3; run.boost = 1; run.policeCd = 999;
      run.onboard = 30; g.bus.setOnboard(30, 60);
      const P = g.police; P.start(85, 140, Math.PI / 2, 15);
      run.chase = { farT: 0, alleyT: 0, bustT: 0, dist: 22, grace: 999, waitTold: true };
      // バスの斜め前から、追ってくるパトカーごと見返す
      // パトカーのすぐ後ろ（少し右上）から、赤色灯ごしに逃げるバスを見る
      g.camOverride = { pos: [P.x - 5.5, 2.9, 143.4], look: [g.bus.x - 2, 1.8, 140], fov: 46 };
      keys.add('KeyW');
    `,
    frame: `
      if (f === 96) keys.add("ShiftLeft");
      const P = g.police, o = g.camOverride;
      o.pos = [P.x - 5.5, 2.9, 143.4];
      o.look = [g.bus.x - 2, 1.8, 140];
    `,
  },
  // 跳ね橋：上がりかけの橋を限界突破で飛び越える（大ジャンプの横カメラ＋スロー）
  bridge: {
    sec: 4.6, hud: 'clean', hideBig: true, q: 'weather=dusk',
    setup: `
      const T = g.traffic;
      for (const o of T.cars) T.spawn(o, { x: 304, z: 250, r: 120 });
      const db = g.drawbridge; db.phase = 'up'; db.timer = 999; db.angle = 0.62;
      db.update = (dt) => { db.blink = (db.blink || 0) + dt; db._apply(); };
      db._apply();
      g.bus.reset(308, 196, 0); g.bus.vz = 25;
      run.boost = 1; run.onboard = 26; g.bus.setOnboard(26, 60);
      // 川の上（橋の東）から真横に見る。バスが左から右へ飛んでいく
      g.camOverride = { pos: [338, 6, 260], look: [304, 6.5, 257], drift: [0, 1.0], fov: 56 };
      keys.add('KeyW'); keys.add('ShiftLeft');
    `,
  },
  // 峠の下り坂：ヘアピンをドリフトで抜ける（下り坂ドリフトは稼ぎ 2 倍）
  touge: {
    sec: 4.4, hud: 'clean', q: 'route=touge&weather=day',
    setup: `
      const T = g.traffic;
      for (const o of T.cars) T.spawn(o, { x: 300, z: 300, r: 10 });
      g.bus.reset(618, 136, 0); g.bus.vz = 17.5;
      run.onboard = 28; g.bus.setOnboard(28, 60);
      g.camOverride = { yaw: -50, dist: 18, height: 36, lookAhead: 0, lookY: 27, fov: 55, follow: 3.5 };
      keys.add('KeyW');
      window.__drift = 0;
    `,
    frame: `
      const y = g.bus.alt || 0;
      g.camOverride.height = 10 + y; g.camOverride.lookY = 1 + y;
      if (!window.__drift && g.bus.z > 157) { window.__drift = f; keys.add('Space'); keys.add('KeyD'); }
      if (window.__drift && f === window.__drift + 16) keys.delete('Space');
      if (window.__drift && f === window.__drift + 50) keys.delete('KeyD');
    `,
  },
  // 結果発表（運行停止処分）
  result: {
    sec: 5.6, hud: 'full', skip: 2.3,
    setup: `
      g.bus.reset(46 * 8, 45.5 * 8, Math.PI / 2);
      for (const s of run.stops) s.status = 'done';
      run.fare = 18250; run.bonus = 2000; run.next = 14;
      const L = run.ledger;
      for (let k = 0; k < 9; k++) L.charge('c' + k, 'cone', 200, 'コーン');
      for (let k = 0; k < 4; k++) L.charge('s' + k, 'sign', 1000, '看板');
      for (let k = 0; k < 3; k++) L.charge('r' + k, 'guardrail', 2000, 'ガードレール');
      for (let k = 0; k < 2; k++) L.charge('v' + k, 'car', 3000, '他車');
      L.chargeEvent('brake', 300, '急ブレーキ'); L.chargeEvent('brake', 300, '急ブレーキ');
      L.chargeEvent('impact', 500, '乗客転倒');
      L.chargeEvent('police', 6000, 'パトカーに御用');
      g._finish('clear');
    `,
  },
  // エンディングの背景：街の空撮（タイトル画面のカメラ）
  ending: {
    sec: 6.0, hud: 'none',
    setup: `
      g.state = 'title';
      g.time = 2.0;
    `,
  },
};

const HUD_CSS = {
  full: '',
  speed: '#hud .panel:not(.speedo), #hud .hud-tc, #hud .hud-tr, #toasts, #hint, #dwell, #touch, #pita-guide { display: none !important; }',
  clean: '#hud .panel, #hud .hud-tc, #hud .hud-tr, #toasts, #hint, #dwell, #touch { display: none !important; }',
  none: '#hud { display: none !important; }',
};

(async () => {
  const want = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const [name, shot] of Object.entries(SHOTS)) {
    if (want.length && !want.includes(name)) continue;
    const t0 = Date.now();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: PREVIEW ? 0.5 : 1.5 });
    // ヒント・ゴーストは撮らない
    await ctx.addInitScript(() => {
      localStorage.setItem('genkai-bus:settings:v1', JSON.stringify({ quality: 'high', hints: false, ghost: false, minimap: true, touch: 'off' }));
      localStorage.setItem('genkai-bus:hints:v1', JSON.stringify({ start: 1, stopZone: 1, late: 1, penalty: 1, stuck: 1, brake: 1 }));
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error(name, 'pageerror', e.message));
    await page.goto(`http://localhost:4173/?capture${shot.q ? '&' + shot.q : ''}${shot.auto ? `&autopilot=${shot.auto === true ? 'fast' : shot.auto}` : ''}`);
    await page.waitForFunction(() => window.__game && window.__step);
    await page.addStyleTag({ content: HUD_CSS[shot.hud] + (shot.hideBig ? ' .bigmsg { display:none !important; }' : '') + ' .bigmsg.count, #loading { display:none !important; }' });
    // 運行開始（カウントダウンは飛ばす）
    await page.evaluate((code) => {
      const g = window.__game;
      g.startRun();
      const run = g.run;
      run.countdown = 0;
      g.state = 'playing';
      g.hud.hideBig();
      const keys = g.input.keys;
      window.__keys = keys;
      new Function('g', 'run', 'keys', code)(g, run, keys);
      g._camSnap = true;
      window.__step(2);
      g.captureLog.length = 0;
    }, shot.setup);
    // 結果画面などは最初の数秒を飛ばす
    if (shot.skip) await page.evaluate((n) => window.__step(n), Math.round(shot.skip * FPS));
    const dir = path.join(TMP, name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const frames = Math.round(shot.sec * FPS);
    const startFrame = await page.evaluate(() => window.__game.captureFrame);
    for (let f = 0; f < frames; f++) {
      await page.evaluate(([code, f]) => {
        const g = window.__game;
        if (code) new Function('g', 'run', 'keys', 'f', code)(g, g.run, window.__keys, f);
        window.__step(1);
      }, [shot.frame || '', f]);
      if (PREVIEW && f % 10) continue;
      await page.screenshot({ path: path.join(dir, `f${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 92 });
    }
    if (PREVIEW) { console.log(`${name}: preview ${dir}`); await ctx.close(); continue; }
    const log = await page.evaluate((sf) => window.__game.captureLog.map((e) => ({ ...e, t: (e.frame - sf - 1) / 30 + e.delay })).filter((e) => e.t >= 0), startFrame);
    fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(log, null, 1));
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(dir, 'f%04d.jpg'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', path.join(OUT, `${name}.mp4`)], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error('ffmpeg failed');
    console.log(`${name}: ${frames} コマ, 効果音 ${log.length} 個, ${((Date.now() - t0) / 1000).toFixed(0)}秒`);
    await ctx.close();
  }
  await browser.close();
})();

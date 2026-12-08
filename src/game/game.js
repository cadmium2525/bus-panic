// ゲーム本体: 描画・ループ・状態遷移・停留所処理・スコア
import * as THREE from 'three';
import { RULES, PENALTY, QUALITY, PHYSICS_DT, BUS, RAMPAGE, INTRO, BOOST, DRIFT, SPECIAL, POLICE, RANKS } from '../config.js';
import { Police } from '../entities/police.js';
import { buildCity } from '../world/city.js';
import { createSky } from '../world/sky.js';
import { buildMountain } from '../world/mountain.js';
import { Atmosphere, WEATHERS, pickWeather, weatherGrip } from '../world/atmosphere.js';
import { MeshBuilder } from '../world/meshBuilder.js';
import { busStopPlateTexture, labelTexture } from '../world/textures.js';
import { Props } from '../entities/props.js';
import { Bus } from '../entities/bus.js';
import { Traffic } from '../entities/traffic.js';
import { Passengers } from '../entities/passengers.js';
import { createStops, inZone, START, ROUTE, stopError, approachPath, legPath, legSeconds, headingDir, courseSchedule } from './stops.js';
import { remainingPassengers, resolveStop, dwellTime, computeScore, rankFor, PenaltyLedger, formatClock, comboBonus, pitaGrade, rampageMultiplier, makiBonus } from './rules.js';
import { Railway } from '../entities/railway.js';
import { Drawbridge, BRIDGE } from '../entities/drawbridge.js';
import { groundAt, setDrawbridge, RAMPS } from '../world/terrain.js';
import { planClosures, planHurry, planRivals, planSpecials, Rival, spotBehind } from './happenings.js';
import { defaultMods, dailyChallenge, seededRandom, MODES } from './modes.js';
import { SpatialHash } from '../core/collision.js';
import { TILE, N, T, tileAt, isDrivableType, solidRectForTile, shortestPath, tileCenter, H_ROADS, V_ROADS, ALLEYS, RAIL } from '../world/map.js';
import { Autopilot } from './autopilot.js';
import { Effects } from '../entities/effects.js';
import { GhostRecorder, GhostBus, loadGhost } from './ghost.js';
import { encodeChallenge, thinGhost, challengeGhost } from './challenge.js';
import { Hints, RAMPAGE_HINTS } from './hints.js';
import { unlockAchievement, achievementById, achievementsForResult } from './achievements.js';
import { loadBest } from '../core/storage.js';
import { ClipRecorder, clipsSupported } from '../core/clips.js';

// 乗客のひとこと
const VOICES = {
  turn: ['うわぁっ！', 'ひぃっ', 'つり革〜！', '曲がりすぎ！'],
  fast: ['飛ばしすぎ！', 'こわい…', '速っ！'],
  hit: ['あっ…', 'なにか轢いた？', 'ちょっと！'],
  car: ['ぎゃああ！', '事故った！？', '保険〜！'],
  rail: ['ガードレールが！', '川に落ちる〜！'],
  ontime: ['定刻だ！', 'さすが！', '間に合った〜'],
  late: ['遅いよ〜', '会社に遅れる！', 'もう歩こうかと…'],
  brake: ['おっとっと', '急ブレーキ！', 'あぶなっ'],
  splash: ['ドボンって…', '川に落ちたぞ'],
  hurry: ['会社に遅刻しそう！', '急いでください！', '会議に間に合わない！'],
  thanks: ['助かった！', 'ありがとう運転手さん！', '間に合った！'],
  pita: ['ピタッと止まった！', 'うまい！', '職人技…'],
  crossing: ['踏切〜！', '止まって！', '電車来てる！'],
  boost: ['うわああぁ！', '限界突破〜！', '速すぎる！', '景色が線に！'],
  drift: ['滑ってる〜！', 'ドリフト！？', '横向いてる！', 'きゃー！'],
  air: ['飛んでる！？', '浮いた〜！'],
  near: ['ひぃっ！', 'ぶつかる！', 'かすった！？'],
  police: ['パトカーだ！', '捕まる〜！', '逃げて！', 'サイレンが…'],
  thrill: ['最高〜！', 'もっと！', 'ひゃっほう！', 'これこれ！'],
  vip: ['…（無言）', '丁寧に頼むよ', 'ほう、上手いね'],
};
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

const FOG_COLOR = 0xd7e7f2;

export function resolveQuality(q) {
  if (q && q !== 'auto' && QUALITY[q]) return q;
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return coarse ? 'low' : 'mid';
}

export class Game {
  constructor({ canvas, hud, minimap, input, audio, settings, ui, debug = {} }) {
    this.canvas = canvas;
    this.hud = hud;
    this.input = input;
    this.audio = audio;
    this.settings = settings;
    this.ui = ui;
    this.debug = debug;
    this.state = 'title';
    this.qualityKey = resolveQuality(settings.quality);
    this.q = QUALITY[this.qualityKey];
    this.time = 0;

    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: 'high-performance', alpha: false });
    this.renderer.setClearColor(FOG_COLOR);
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(FOG_COLOR, 30, this.q.fogFar);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.4, this.q.fogFar + 40);

    // 光源
    this.hemi = new THREE.HemisphereLight(0xe6f0ff, 0x8f8470, 1.55);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.1);
    this.sun.position.set(-60, 110, 40);
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 300;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // 世界
    this.stops = createStops();
    for (const st of this.stops) st.baseScheduled = st.scheduled; // 通常の時刻表（モードや通行止めで書き換えても戻せるように）
    this.city = buildCity(this.scene, { decorDensity: this.q.decorDensity, stops: this.stops });
    this.sky = createSky(this.scene);
    // 街の東の山（峠線で走る。ほかの路線では遠景）
    this.mountain = buildMountain(this.scene, { decorDensity: this.q.decorDensity, stops: this.stops });
    // 天気と時間帯（晴れ・雨・夕方・夜）
    this.atmo = new Atmosphere({ scene: this.scene, renderer: this.renderer, hemi: this.hemi, sun: this.sun, sky: this.sky, city: this.city });
    this.atmo.addNeon(this.stops);
    this.staticHash = new SpatialHash(16);
    for (const c of this.city.colliders.circles) this.staticHash.insertAABB(c, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r);

    this._makeProps();
    this.effects = new Effects(this.scene, { lowQuality: this.qualityKey === 'low' });
    this.effects.ground = groundAt;
    this.ghost = new GhostBus(this.scene);
    this.ghost.groundFn = groundAt;
    this.hints = new Hints();
    this.timeScale = 1;
    this.slowmo = 0;
    this.bus = new Bus(this.scene);
    this.traffic = new Traffic(this.scene, this.city.intersections, {
      count: this.q.cars,
      onHit: (car, t) => this._onCarHit(car, t),
      onChain: (car, t) => this._onCarHit(car, t, true),
      onHonk: (car) => {
        if (this.state === 'playing' && Math.hypot(car.x - this.bus.x, car.z - this.bus.z) < 40) this.audio.play('honk', { volume: 0.45 });
      },
    });
    this.passengers = new Passengers(this.scene, 300);
    this.passengers.ground = groundAt;
    this.railway = new Railway(this.scene, this.city.crossings, { period: 34 });
    // 跳ね橋（C 通りの川の上）。地面の高さはジャンプ台・跳ね橋から読む
    this.drawbridge = new Drawbridge(this.scene);
    setDrawbridge(this.drawbridge);
    this.bus.groundFn = groundAt;
    // 車は踏切と跳ね橋の遮断機の両方で止まる
    const rw = this.railway, db = this.drawbridge;
    this.stopper = { shouldStop: (x, z, h) => Math.min(rw.shouldStop(x, z, h), db.shouldStop(x, z, h)) };
    this.traffic.railway = this.stopper;
    this.traffic.ground = groundAt;
    this.rival = new Rival(this.scene);
    this.rival.railway = this.stopper;
    this.rival.bus.groundFn = groundAt;
    this.police = new Police(this.scene);
    this.police.stopper = this.stopper;
    // 踏切の一時停止：車・ライバル・パトカーも停止線の手前で一度止まる
    this.police.rail = this.railway;
    this.traffic.rail = this.railway;
    this.rival.rail = this.railway;
    this.police.groundFn = groundAt;
    this.rival.traffic = this.traffic;
    this.rival.player = this.bus;
    this.traffic.extraBuses = [this.rival];
    this._buildStopVisuals();
    this._buildMarker();
    this._buildHurryMarkers();

    this.minimap = minimap;
    const ap = debug.autopilot;
    this.autopilot = ap
      ? new Autopilot(
          ap.includes('fast')
            ? { alleys: ap.includes('alley'), cruise: 19.5, turnSpeed: 8.5, decel: 7.2 }
            : ap.includes('careful')
              ? { alleys: ap.includes('alley'), cruise: 12.5, turnSpeed: 5.5, decel: 4.5 } // 慎重な人（時速 45km）
              : { alleys: ap.includes('alley') },
        )
      : null;
    if (this.autopilot && !ap.includes('wild')) {
      this.autopilot.railway = this.stopper;
      this.autopilot.rail = this.railway;
      this.autopilot.traffic = this.traffic;
    }

    this.applyQuality(this.qualityKey);
    this._resetWorld();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => this.resize());

    this._acc = 0;
    this._last = performance.now();
    this._lastRender = 0;
    this._loop = this._loop.bind(this);
    this.cam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), shake: 0, fov: 60 };
    // 撮影モード（PV 用）：自動では進めず、外から 1 コマずつ進める
    if (debug.capture) {
      this.captureLog = [];
      const play = audio.play.bind(audio);
      audio.play = (key, opts = {}) => {
        this.captureLog.push({ key, frame: this.captureFrame || 0, volume: opts.volume ?? 1, delay: opts.delay || 0 });
        return play(key, opts);
      };
      window.__step = (n = 1, dt = 1 / 30) => {
        for (let i = 0; i < n; i++) {
          this.captureFrame = (this.captureFrame || 0) + 1;
          if (debug.advanceClock) debug.advanceClock(dt * 1000);
          this.frame(dt);
        }
        return this.captureFrame;
      };
    } else requestAnimationFrame(this._loop);
  }

  /** シェア画像の背景用の 1200×630 の canvas。運行中のいちばんの見せ場があればその画面、なければいまの画面 */
  snapshot() {
    try {
      let src = this._bestShot && this._bestShot.canvas;
      if (!src) {
        this.renderer.render(this.scene, this.camera);
        src = this.renderer.domElement;
      }
      const W = 1200, H = 630;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const k = Math.max(W / src.width, H / src.height);
      const w = W / k, h = H / k;
      c.getContext('2d').drawImage(src, (src.width - w) / 2, (src.height - h) / 2, w, h, 0, 0, W, H);
      return c;
    } catch (_) {
      return null;
    }
  }

  // ---------------- 設定 ----------------
  applyQuality(key) {
    this.qualityKey = resolveQuality(key);
    this.q = QUALITY[this.qualityKey];
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.dprCap));
    const shadows = this.q.shadows;
    if (r.shadowMap.enabled !== shadows) {
      r.shadowMap.enabled = shadows;
      this.scene.traverse((o) => {
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) m.needsUpdate = true;
        }
      });
    }
    this.sun.castShadow = shadows;
    this.props.setShadows(shadows);
    this.traffic.setShadows(shadows);
    this.bus.setShadowMode(shadows);
    this.scene.fog.far = this.q.fogFar;
    this.scene.fog.near = Math.min(60, this.q.fogFar * 0.25);
    this.camera.far = this.q.fogFar + 40;
    if (this.atmo) this.atmo.set(this.atmo.id, this.q.fogFar);
    this.camera.updateProjectionMatrix();
    this.resize();
  }

  resize() {
    const vv = window.visualViewport;
    const w = Math.round(vv ? vv.width : window.innerWidth);
    const h = Math.round(vv ? vv.height : window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.viewW = w;
    this.viewH = h;
  }

  // ---------------- 停留所の見た目 ----------------
  _buildStopVisuals() {
    const mb = new MeshBuilder();
    const marks = new MeshBuilder();
    const plateTex = busStopPlateTexture();
    const plateGeo = new THREE.CircleGeometry(0.42, 20);
    const plateMat = new THREE.MeshLambertMaterial({ map: plateTex, emissive: 0x222222, side: THREE.DoubleSide });
    for (const s of this.stops) {
      const { x, z } = s.pole;
      // 峠の停留所は坂の上（地面の高さに合わせる）
      const gy = Math.max(0, groundAt(x, z));
      const y0 = mb.vertexCount;
      mb.cylinder(x, 0.15, z, 0.06, 2.6, '#c7ccd0', 6);
      mb.box(x - 0.35, 0.15, z - 0.35, x + 0.35, 0.3, z + 0.35, '#5f6468');
      // 時刻表
      const ax = s.along.x, az = s.along.z;
      mb.box(x - 0.25 + ax * 0.1, 1.2, z - 0.25 + az * 0.1, x + 0.25 + ax * 0.1, 1.9, z + 0.25 + az * 0.1, '#f4f4f4');
      const plate = new THREE.Mesh(plateGeo, plateMat);
      plate.position.set(x, 2.55 + gy, z);
      plate.rotation.y = Math.atan2(s.along.x, s.along.z);
      this.scene.add(plate);
      // 屋根付き待合所（一部）
      if (s.index % 3 === 1 || s.terminal) {
        const cx = s.curbDir.x, cz = s.curbDir.z;
        const bx = x + cx * 0.6 - ax * 3.5, bz = z + cz * 0.6 - az * 3.5;
        const len = 3.2;
        const x0 = Math.min(bx - ax * len, bx + ax * len) - Math.abs(cx) * 0.5;
        const x1 = Math.max(bx - ax * len, bx + ax * len) + Math.abs(cx) * 0.5;
        const z0 = Math.min(bz - az * len, bz + az * len) - Math.abs(cz) * 0.5;
        const z1 = Math.max(bz - az * len, bz + az * len) + Math.abs(cz) * 0.5;
        mb.box(x0, 2.4, z0, x1, 2.55, z1, '#1f8a4c');
        mb.box(x0 + Math.abs(cz) * 0.1 + Math.abs(cx) * 0.0, 0.15, z0, x0 + 0.1 + Math.abs(cx) * 0.9, 2.4, z0 + 0.1 + Math.abs(cz) * 0.9, '#9aa3a8');
        mb.box(x1 - 0.1 - Math.abs(cx) * 0.9, 0.15, z1 - 0.1 - Math.abs(cz) * 0.9, x1, 2.4, z1, '#9aa3a8');
      }
      if (gy) for (let k = y0; k < mb.vertexCount; k++) mb.pos[k * 3 + 1] += gy;
      // 路面の停留所枠（黄色）
      const zn = s.zone;
      const Y = 0.025, w = 0.22, col = '#f0c330';
      const gyAt = (xx, zz) => Y + Math.max(0, groundAt(xx, zz));
      const fl = (xa, za, xb, zb) => marks.quad([xa, gyAt(xa, zb), zb], [xb, gyAt(xb, zb), zb], [xb, gyAt(xb, za), za], [xa, gyAt(xa, za), za], col);
      const X0 = zn.cx - zn.hx + 0.3, X1 = zn.cx + zn.hx - 0.3, Z0 = zn.cz - zn.hz + 0.3, Z1 = zn.cz + zn.hz - 0.3;
      fl(X0, Z0, X1, Z0 + w);
      fl(X0, Z1 - w, X1, Z1);
      fl(X0, Z0, X0 + w, Z1);
      fl(X1 - w, Z0, X1, Z1);
      // 「バス」の代わりに斜線
      const along = zn.hx > zn.hz;
      for (let k = -2; k <= 2; k++) {
        if (along) fl(zn.cx + k * 2.4 - 0.12, Z0 + 1.2, zn.cx + k * 2.4 + 0.12, Z1 - 1.2);
        else fl(X0 + 1.2, zn.cz + k * 2.4 - 0.12, X1 - 1.2, zn.cz + k * 2.4 + 0.12);
      }
      // ピタ止めの白枠（ここにバスをぴったり止める）
      const tg = s.target;
      const hl = BUS.length / 2 + 0.25, hw = BUS.width / 2 + 0.2, ww = 0.16, white = '#f4f4f4';
      const wl = (xa, za, xb, zb) => marks.quad([xa, gyAt(xa, zb) + 0.004, zb], [xb, gyAt(xb, zb) + 0.004, zb], [xb, gyAt(xb, za) + 0.004, za], [xa, gyAt(xa, za) + 0.004, za], white);
      const ax2 = Math.abs(s.along.x) > 0.5;
      const PX0 = tg.x - (ax2 ? hl : hw), PX1 = tg.x + (ax2 ? hl : hw);
      const PZ0 = tg.z - (ax2 ? hw : hl), PZ1 = tg.z + (ax2 ? hw : hl);
      // 角だけ描く（L 字 × 4）＋中央の十字
      const c = 1.6;
      for (const [cx0, cz0, sx, sz] of [[PX0, PZ0, 1, 1], [PX1, PZ0, -1, 1], [PX0, PZ1, 1, -1], [PX1, PZ1, -1, -1]]) {
        wl(Math.min(cx0, cx0 + sx * c), Math.min(cz0, cz0 + sz * ww), Math.max(cx0, cx0 + sx * c), Math.max(cz0, cz0 + sz * ww));
        wl(Math.min(cx0, cx0 + sx * ww), Math.min(cz0, cz0 + sz * c), Math.max(cx0, cx0 + sx * ww), Math.max(cz0, cz0 + sz * c));
      }
      if (ax2) wl(tg.x - 0.09, PZ0 + 0.5, tg.x + 0.09, PZ1 - 0.5);
      else wl(PX0 + 0.5, tg.z - 0.09, PX1 - 0.5, tg.z + 0.09);
    }
    const m1 = new THREE.Mesh(mb.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    m1.castShadow = true;
    this.scene.add(m1);
    const m2 = new THREE.Mesh(marks.build(), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.scene.add(m2);
  }

  _buildMarker() {
    const g = new THREE.Group();
    const zoneMat = new THREE.MeshBasicMaterial({ color: 0x3cff8a, transparent: true, opacity: 0.28, depthWrite: false });
    const zone = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), zoneMat);
    zone.renderOrder = 2;
    g.add(zone);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0x8dffb9, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 60, 12, 1, true), beamMat);
    beam.position.y = 30;
    beam.renderOrder = 3;
    g.add(beam);
    // 下向き矢印
    const arrowGeo = new THREE.ConeGeometry(1.1, 2.2, 4);
    arrowGeo.rotateX(Math.PI);
    const arrow = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: 0xffd23f }));
    g.add(arrow);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
    label.scale.set(9, 2.8, 1);
    label.renderOrder = 5;
    g.add(label);
    this.scene.add(g);
    this.marker = { group: g, zone, zoneMat, beam, arrow, label, stopIndex: -1 };
  }

  _setMarker(stop) {
    const m = this.marker;
    if (!stop) {
      m.group.visible = false;
      m.stopIndex = -1;
      return;
    }
    m.group.visible = true;
    if (m.stopIndex === stop.index) return;
    m.stopIndex = stop.index;
    const zn = stop.zone;
    m.zone.scale.set(zn.hx * 2 - 0.6, 0.6, zn.hz * 2 - 0.6);
    // 峠の停留所は坂の上
    const gy = Math.max(0, groundAt(zn.cx, zn.cz));
    m.baseY = gy;
    m.zone.position.set(zn.cx, 0.3 + gy, zn.cz);
    // 光の柱と矢印はピタ止めの位置（バスの中心をここに）
    const tg = stop.target || { x: zn.cx, z: zn.cz };
    m.beam.position.set(tg.x, 30 + gy, tg.z);
    m.arrow.position.set(tg.x, 6.5 + gy, tg.z);
    if (m.label.material.map) m.label.material.map.dispose();
    m.label.material.map = labelTexture([stop.terminal ? '終点' : `次は ${stop.index + 1}番`, stop.name]);
    m.label.material.needsUpdate = true;
    m.label.position.set(zn.cx, 9.5, zn.cz);
  }

  // ---------------- 状態遷移 ----------------
  _resetWorld() {
    // タイトル画面の空は路線に合わせる（繁華街線は夜）
    const titleSky = ROUTE.id === 'night' ? 'night' : 'day';
    if (this.atmo && this.atmo.id !== titleSky) this.atmo.set(titleSky, this.q.fogFar);
    this.bus.reset(START.x, START.z, START.heading);
    this.traffic.spawnAll({ x: START.x, z: START.z, r: 60 });
    this.passengers.populate(this.stops);
    this.rival.stop();
    this.run = null;
    this._setMarker(null);
    if (this.hurryMarks) for (const m of this.hurryMarks) m.visible = false;
  }

  // 急ぎの客がいる停留所の目印
  _buildHurryMarkers() {
    const tex = labelTexture(['急ぎの客', '早く運んで！'], { accent: '#ff8a3d', bg: 'rgba(120,30,10,0.85)' });
    this.hurryMarks = this.stops.map((s) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
      sp.scale.set(4.4, 1.4, 1);
      sp.position.set(s.pole.x, 4.2, s.pole.z);
      sp.visible = false;
      this.scene.add(sp);
      return sp;
    });
  }

  /** 個性のある乗客が待っている停留所の上の札 */
  _updateSpecialMarkers() {
    if (!this.specialMarks) {
      const T = {
        vip: labelTexture(['VIP', '丁寧に運んで'], { accent: '#ffd400', bg: 'rgba(20,20,20,0.88)' }),
        school: labelTexture(['修学旅行', `${SPECIAL.schoolCount}人の団体`], { accent: '#8fd0ff', bg: 'rgba(20,40,90,0.85)' }),
        thrill: labelTexture(['スリル好き', '暴れて運んで'], { accent: '#ff7ac6', bg: 'rgba(90,10,60,0.85)' }),
      };
      this.specialMarks = this.stops.map((s) => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.vip, transparent: true, depthWrite: false }));
        sp.scale.set(4.4, 1.4, 1);
        sp.position.set(s.pole.x, 5.7, s.pole.z);
        sp.visible = false;
        this.scene.add(sp);
        return sp;
      });
      this.specialTex = T;
    }
    const run = this.run;
    this.specialMarks.forEach((m, i) => {
      const sp = run && run.specials && run.specials.find((x) => x.from === i && x.state === 'waiting');
      m.visible = !!sp;
      if (sp) m.material.map = this.specialTex[sp.type];
    });
  }

  /** 個性のある乗客を送り届けた */
  _deliverSpecial(sp, res) {
    const run = this.run;
    const bus = this.bus;
    const tipMult = run.mods.tipMult;
    const pay = (amt, label) => {
      run.tips += amt;
      run.specialTips = (run.specialTips || 0) + amt;
      this._floatWorld(bus.x, 5.6, bus.z, `${label} +¥${amt.toLocaleString()}`, 'pita');
      this.audio.play('tip', { volume: 0.8, delay: 0.4 });
    };
    sp.state = 'done';
    if (sp.type === 'vip') {
      const mood = Math.round(sp.mood);
      if (mood >= 70) {
        pay(SPECIAL.vipTip[0] * tipMult, `VIP ご満悦（機嫌 ${mood}%）`);
        this.hud.toast('VIP「素晴らしい運転だった」', 'achieve');
        if (mood >= 90) this._unlock('vipcalm');
      } else if (mood >= 40) {
        pay(SPECIAL.vipTip[1] * tipMult, `VIP まあまあ（機嫌 ${mood}%）`);
      } else {
        sp.state = 'failed';
        run.ledger.chargeEvent('vip', SPECIAL.vipComplaint * run.mods.fineMult, 'VIP からクレーム', run.t);
        this.hud.toast(`VIP からクレーム！ −¥${(SPECIAL.vipComplaint * run.mods.fineMult).toLocaleString()}`, 'bad');
        this._floatWorld(bus.x, 5.6, bus.z, 'VIP からクレーム', 'fine big');
      }
    } else if (sp.type === 'school') {
      if (res.onTime) {
        pay(SPECIAL.schoolBonus * tipMult, '修学旅行の団体を定時に');
        this.hud.toast('先生「時間どおり！ ありがとうございました」', 'achieve');
      } else {
        sp.state = 'failed';
        this.hud.toast('団体が遅れて到着…（ボーナスなし）', 'warn');
      }
    } else {
      const pts = Math.floor(sp.thrill);
      if (pts > 0) {
        pay(pts * SPECIAL.thrillPer * tipMult, `スリル代 ${pts}/${SPECIAL.thrillMax}`);
        if (pts >= SPECIAL.thrillMax) this._unlock('thrill5');
      } else {
        sp.state = 'failed';
        this.hud.toast('スリル好き「退屈だった…」', 'warn');
      }
    }
  }

  // ---------------- パトカー ----------------
  _heat(amount) {
    const run = this.run;
    if (!run || !run.policeOn) return;
    run.heat = Math.min(100, run.heat + amount * (run.mods.heatMult || 1));
  }

  _updatePolice(dt) {
    const run = this.run;
    const bus = this.bus;
    const P = this.police;
    if (!run.policeOn) return;
    const kmh = bus.speed * 3.6;
    const chasing0 = P.state === 'chase';
    // 速度超過・限界突破で手配度が上がるのは、追われていないときだけ（追われている間は事故や踏切無視で上がる）
    if (!chasing0) {
      if (kmh > POLICE.speedKmh) this._heat(POLICE.speeding * dt);
      if (run.boosting) this._heat(POLICE.boost * dt);
    }
    if (!chasing0 && kmh < 60) run.heat = Math.max(0, run.heat - POLICE.cool * dt);
    const stars = this._stars();
    if (stars > run.stars && chasing0) this.hud.toast(`手配度 ${'★'.repeat(stars)}！ パトカーが速くなった`, 'bad');
    run.stars = stars;
    // 乗降中・停留所に止まりかけ・遮断機の前で待っている間は、パトカーは手を出さない
    const atStop = run.stops[run.next] && inZone(this.stops[run.next], bus.x, bus.z) && bus.speed < 4;
    const gateWait = bus.speed < 3.5 && this.stopper.shouldStop(bus.x, bus.z, bus.h) < 45;
    // 踏切の手前で一時停止している（しようとしている）間も手を出さない
    const crossWait = bus.speed < 3.5 && run.crApproach && run.crApproach.dist - BUS.length / 2 < 15;
    const hold = run.serving >= 0 || atStop || gateWait || crossWait;
    // 見張り：次に渡る踏切のそばで待ち構える
    this._updateWatch();
    // 出動（バスの後ろ 40m 以上離れたところから。近くにしか出られなければ少し待つ）
    if (stars >= 1 && !chasing0 && P.state !== 'fly' && run.serving < 0 && !hold && run.policeCd < run.t) {
      const spot = spotBehind(bus, 70, 40);
      if (spot) {
        P.start(spot.x, spot.z, spot.h, Math.min(14, bus.speed));
        this._chaseBegin(stars);
      }
    }
    if (P.state !== 'off') P.update(dt, bus, POLICE.speed[Math.max(1, stars)], this.traffic, hold);
    const chasing = P.state === 'chase';
    this.hud.chased(chasing);
    if (!chasing) {
      this.audio.setLoopGain('siren', 0);
      return;
    }
    const d = Math.hypot(P.x - bus.x, P.z - bus.z);
    run.chase.dist = d;
    this.audio.setLoopGain('siren', 0.45 * (d <= 15 ? 1 : d >= 220 ? 0 : Math.pow(1 - (d - 15) / 205, 1.5)));
    // 乗降・遮断機待ちが終わってから 2.5 秒は御用にしない（発車ダッシュで振り切るチャンス）
    if (hold) {
      run.chase.grace = run.t + 2.5;
      if (run.serving >= 0 && !run.chase.waitTold) {
        run.chase.waitTold = true;
        this.hud.toast('パトカーは乗降が終わるのを待っている… 発車ダッシュで振り切れ！', 'warn');
      }
    }
    // 御用：すぐ近くで、遅く走っている（または止まっている）
    if (d < POLICE.bustDist && bus.speed < 3.5 && run.t > run.chase.grace) run.chase.bustT += dt;
    else run.chase.bustT = 0;
    if (run.chase.bustT > POLICE.bustSec) return this._busted(Math.max(1, stars));
    // 振り切り：十分に離れるか、路地に逃げ込む
    const inAlley = tileAt(Math.floor(bus.x / TILE), Math.floor(bus.z / TILE)) === T.ALLEY;
    run.chase.farT = d > POLICE.escapeDist ? run.chase.farT + dt : 0;
    run.chase.alleyT = inAlley && d > 35 ? run.chase.alleyT + dt : 0;
    if (run.chase.farT > POLICE.escapeSec || run.chase.alleyT > POLICE.alleySec) this._escaped(Math.max(1, stars), inAlley ? 'alley' : 'far');
  }

  /** 手配度の ★ の数 */
  _stars() {
    const h = this.run.heat;
    return h >= 90 ? 3 : h >= 60 ? 2 : h >= 30 ? 1 : 0;
  }

  /** 追跡を始める（パトカーはもう走りだしている）。watch：踏切の見張りに見つかった */
  _chaseBegin(stars, watch = false) {
    const run = this.run;
    run.stars = stars;
    run.chase = { farT: 0, alleyT: 0, bustT: 0, dist: watch ? 20 : 70, grace: run.t + 2, waitTold: false };
    this.audio.startLoop('siren');
    if (watch) this.hud.big('見つかった！', '踏切で一時停止しなかった　追われている間は稼ぎ 2 倍！', 2, 'bad');
    else this.hud.big('パトカー出動！', `手配度 ${'★'.repeat(stars)}　追われている間は稼ぎ 2 倍！`, 2, 'bad');
    this._hint('police');
    if (run.onboard > 0) this._voice('police', 1, true);
  }

  /** 順路で渡る踏切（向きつき）と、そのうち見張りのパトカーがいる踏切 */
  _planCrossings(run, mods) {
    const out = [];
    run.course.forEach((i, k) => {
      const ps = k ? this.stops[run.course[k - 1]] : null;
      const p = legPath(ps, this.stops[i], run.blocked) || legPath(ps, this.stops[i]);
      if (!p) return;
      for (let j = 1; j < p.path.length; j++) {
        const a = p.path[j - 1], b = p.path[j];
        if (!RAIL.rows.includes(b.r) || RAIL.rows.includes(a.r)) continue;
        const x = (b.c + 0.5) * TILE;
        const c = this.railway.crossings.find((cc) => x > cc.x0 && x < cc.x1);
        if (c) out.push({ c, dir: b.r > a.r ? 1 : -1, leg: k, passed: false, watched: false });
      }
    });
    // 見張りは踏切ごとに半分くらいの確率（警察24時は全部）。順路に踏切があれば少なくとも 1 か所。挑戦状の相手とも同じ
    if (run.policeOn && !run.rampage && run.mode !== 'intro') {
      const rnd = seededRandom((run.seed ^ 0x2c1b3a) >>> 0);
      const uniq = [...new Set(out.map((e) => e.c))];
      const watched = new Set(uniq.filter(() => rnd() < ((mods.heatMult || 1) > 1 ? 1 : POLICE.watchChance)));
      if (!watched.size && uniq.length) watched.add(uniq[Math.floor(rnd() * uniq.length)]);
      for (const e of out) e.watched = watched.has(e.c);
    }
    return out;
  }

  /** 見張りのパトカーが止まる場所：踏切を渡った先の路肩（南側・東の端） */
  _watchSpot(c) {
    return { x: c.x1 - 1.2, z: RAIL.z1 + 9, h: 0 };
  }

  /** いま、この踏切を見張っているパトカー（いなければ null） */
  _watcherAt(c) {
    const P = this.police;
    return P.state === 'watch' && P.watchKey === c.x0 && Math.hypot(P.x - this.bus.x, P.z - this.bus.z) < 95 ? P : null;
  }

  /** 次に渡る踏切に見張りがいるなら、そのそばにパトカーを置く（バスから見えないくらい離れているときだけ動かす） */
  _updateWatch() {
    const run = this.run;
    const P = this.police;
    const bus = this.bus;
    if (!run.crossPlan.length || run.rampage) return;
    const leg = run.course.indexOf(run.next);
    const next = run.crossPlan.find((e) => !e.passed && e.leg >= leg);
    const target = next && next.watched ? next.c : null;
    if (P.state === 'watch') {
      if ((!target || P.watchKey !== target.x0) && Math.hypot(P.x - bus.x, P.z - bus.z) > 90) P.stop();
      return;
    }
    if (P.state !== 'off' || !target || run.policeCd > run.t) return;
    const sp = this._watchSpot(target);
    if (Math.hypot(sp.x - bus.x, sp.z - bus.z) > 90) P.watch(sp.x, sp.z, sp.h, target.x0);
  }

  _busted(stars) {
    const run = this.run;
    const bus = this.bus;
    // パトカーがバスの横に寄せて止まる。バスも少しのあいだ止められる
    this.police.arrest(bus);
    this.audio.setLoopGain('siren', 0);
    this.audio.play('busted', { volume: 0.9 });
    run.heat = 0;
    run.policeCd = run.t + 8;
    run.busted++;
    run.bustHold = run.t + 1.5;
    this._floatWorld(this.police.x, 3.2, this.police.z, '止まりなさい！', 'fine');
    if (run.rampage) {
      // 暴走モード：コンボが途切れて減点
      const rp = run.rampage;
      const loss = Math.min(rp.points, 2000 * stars);
      rp.points -= loss;
      rp.chain = 0;
      this.hud.big('御用！', `コンボが途切れた　−${loss.toLocaleString()}点`, 1.8, 'bad');
      return;
    }
    const fine = POLICE.bustFine * stars * run.mods.fineMult;
    run.ledger.chargeEvent('police', fine, 'パトカーに御用', run.t);
    // 見られていた踏切の一時停止違反は、ここでまとめて払う
    const tk = run.tickets;
    run.tickets = 0;
    const tf = tk * POLICE.stopFine * run.mods.fineMult;
    if (tk) run.ledger.chargeEvent('crossStop', tf, `踏切一時停止違反 ×${tk}`, run.t);
    // 金額は見出しに出すので、バスの上には重ねて出さない
    if (tk) this.hud.big('御用！', `−¥${(fine + tf).toLocaleString()}（踏切の一時停止違反 ${tk} 件を含む）`, 2.2, 'bad');
    else this.hud.big('御用！', `パトカーに捕まった −¥${fine.toLocaleString()}`, 2, 'bad');
    this._highlight('パトカーに御用', 45, 2.5, 0.2, 'police');
  }

  _escaped(stars, how) {
    const run = this.run;
    const bus = this.bus;
    // パトカーはあきらめて止まる（赤色灯を消す）
    this.police.giveUp();
    this.audio.setLoopGain('siren', 0);
    this.audio.play('escape', { volume: 0.8 });
    run.heat = 0;
    run.policeCd = run.t + 10;
    run.escapes++;
    const bonus = POLICE.escapeBonus * stars;
    if (run.rampage) run.rampage.points += bonus * 2;
    else run.skill += bonus;
    const why = how === 'alley' ? '路地でまいた' : how === 'bridge' ? '跳ね橋を飛んでまいた' : 'パトカーを置き去り';
    // 振り切れば、見られていた一時停止違反は帳消し
    const tk = run.tickets;
    run.tickets = 0;
    this.hud.big('振り切った！', `${why}　+¥${bonus.toLocaleString()}${tk ? `　違反 ${tk} 件は帳消し` : ''}`, 2, 'good');
    this._floatWorld(bus.x, 4, bus.z, `振り切り +¥${bonus.toLocaleString()}`, 'pita');
    this._floatWorld(this.police.x, 3, this.police.z, 'あきらめた…', 'fine');
    if (stars >= 3) this._unlock('escape3');
    this._highlight('パトカーを振り切る', 40 + stars * 8, 2, 0.15, 'escape');
  }

  /** バスがパトカーにぶつかった：速ければパトカーが吹っ飛ぶ（公務執行妨害） */
  _onPoliceHit(hit) {
    const run = this.run;
    const bus = this.bus;
    const P = this.police;
    if (!run || this.state !== 'playing' || (P.state !== 'chase' && P.state !== 'watch')) return;
    const toward = -(bus.vx * hit.nx + bus.vz * hit.nz);
    if (bus.speed < 7 || toward < 4) return;
    P.knock(bus.vx * 0.8 - hit.nx * 6, bus.vz * 0.8 - hit.nz * 6, 6 + bus.speed * 0.4);
    this.audio.play('car', { volume: 1 });
    this.audio.play('glass', { volume: 0.6, delay: 0.03 });
    this.audio.setLoopGain('siren', 0);
    this.effects.carCrash(P.x, P.z, bus.vx * 0.4, bus.vz * 0.4);
    this.cam.shake = Math.max(this.cam.shake, 1);
    this.cam.punch = 1.2;
    this.slowmo = 0.6;
    run.policeCd = run.t + 4;
    this._heat(POLICE.ram);
    this._addBoost(BOOST.car);
    this._unlock('ram');
    this._highlight('パトカーを吹っ飛ばす', 70, 3.5, 0.3, 'police');
    if (run.rampage) {
      run.rampage.points += 6000;
      this._floatWorld(P.x, 3, P.z, '+6,000 パトカー撃破', 'fare');
      return;
    }
    const fine = POLICE.ramFine * run.mods.fineMult;
    run.ledger.chargeEvent('police', fine, '公務執行妨害', run.t);
    this._floatWorld(P.x, 3, P.z, `公務執行妨害 −¥${fine.toLocaleString()}`, 'fine big');
  }

  /** 荒い運転（VIP の機嫌が下がる）・スリル（スリル好きが喜ぶ）。kind ごとの量は SPECIAL */
  _rough(kind, units = 1) {
    const run = this.run;
    if (!run || !run.specials) return;
    for (const sp of run.specials) {
      if (sp.state !== 'riding') continue;
      if (sp.type === 'vip' && SPECIAL.vipLoss[kind]) {
        const before = sp.mood;
        sp.mood = Math.max(0, sp.mood - SPECIAL.vipLoss[kind] * units);
        // なぜ機嫌が下がったかを見せる（続けて下がるもの＝限界突破・ドリフト・ジャンプは 5% たまるごと）
        sp.loss = sp.loss || {};
        sp.loss[kind] = (sp.loss[kind] || 0) + (before - sp.mood);
        if (sp.loss[kind] >= 5 || units === 1) {
          const why = { prop: '物をはねた', crash: 'ぶつけた', impact: '乗客が転んだ', brake: '急ブレーキ', boost: '限界突破', drift: 'ドリフト', air: 'ジャンプ', near: 'ニアミス' }[kind] || '荒い運転';
          const n = Math.round(sp.loss[kind]);
          sp.loss[kind] = 0;
          if (n >= 1) this._floatWorld(this.bus.x, 5.4, this.bus.z, `🎩 VIP 機嫌 −${n}%（${why}）`, 'fine');
        }
        if (before >= 70 && sp.mood < 70) this.hud.toast('VIP の顔が曇ってきた…（丁寧に！）', 'warn');
        if (before >= 40 && sp.mood < 40) this.hud.toast('VIP が激怒！ このままだとクレームに…', 'bad');
      }
      if (sp.type === 'thrill' && SPECIAL.thrillGain[kind]) {
        const before = Math.floor(sp.thrill);
        sp.thrill = Math.min(SPECIAL.thrillMax, sp.thrill + SPECIAL.thrillGain[kind] * units);
        if (Math.floor(sp.thrill) > before) {
          this._floatWorld(this.bus.x, 5, this.bus.z, `スリル ${Math.floor(sp.thrill)}/${SPECIAL.thrillMax}！`, 'pita');
          this._voice('thrill', 1, true);
        }
      }
    }
  }

  _updateHurryMarkers() {
    const run = this.run;
    this.hurryMarks.forEach((m, i) => {
      m.visible = !!run && run.hurry.some((h) => h.from === i && h.state === 'waiting');
    });
  }

  /** ゴースト対戦の挑戦状（URL から読んだもの）。null で解除 */
  setChallenge(ch) {
    this.challenge = ch && !ch.error && ch.pts ? ch : null;
  }

  startRun(mode = this.lastMode || 'normal', opts = { vs: this.lastVs }) {
    this.audio.unlock();
    // ゴースト対戦：相手と同じモード・乱数の種・天気で走る
    const vs = opts && opts.vs && this.challenge ? this.challenge : null;
    if (vs) mode = vs.m === 'daily' ? 'daily' : 'normal';
    // 入門コースと日替わりは本線だけ
    if (ROUTE.id !== 'main' && (mode === 'intro' || mode === 'daily')) mode = 'normal';
    this.mode = mode;
    this.lastMode = mode;
    this.lastVs = !!vs;
    const dk = vs && vs.d ? vs.d.split('-').map(Number) : null;
    const daily = mode === 'daily' ? dailyChallenge(dk ? new Date(dk[0], dk[1] - 1, dk[2]) : new Date()) : null;
    const mods = daily ? daily.mods : defaultMods();
    if (mode === 'rampage' || mode === 'intro') Object.assign(mods, { closures: 0, hurry: 0, rivals: 0, vip: 0, school: 0, thrill: 0 });
    // 入門コース：パトカー・跳ね橋なし、電車もめったに来ない
    if (mode === 'intro') Object.assign(mods, { police: false, bridge: 0, trainPeriod: 90 });
    // 短い路線（10 停留所）は急ぎの客を少なめに（序盤に詰め込みすぎない）
    if (this.stops.length < 12 && mode === 'normal') mods.hurry = Math.min(mods.hurry, 2);
    const intro = mode === 'intro';
    // このモードで回る停留所（入門コースは一部だけ）
    const course = intro ? INTRO.course.slice() : this.stops.map((s) => s.index);
    const seed = daily ? daily.seed : vs ? vs.s >>> 0 : this.debug.seed || (Math.random() * 4294967296) >>> 0;
    const rnd = seededRandom(seed);
    // 電車の間隔・他の車の配置も種から（ハプニングの乱数とは別の流れ）
    this.railway.rnd = seededRandom((seed ^ 0x51ed27) >>> 0);
    this.traffic.rnd = seededRandom((seed ^ 0x7a1c55) >>> 0);
    // ハプニングの準備（工事の通行止めは小物として置く）
    const closures = planClosures(this.traffic.nodes, this.stops, START, rnd, mods.closures);
    const extra = closures.flatMap((c) => c.spawns);
    this._rebuildProps(extra);
    this.traffic.setClosed(closures.map((c) => [c.a, c.b]));
    this._resetWorld();
    this.railway.reset();
    this.railway.setPeriod(mods.trainPeriod);
    // 跳ね橋：ふだんは順路のバスが近づいたときに上がる（暴走モードでは勝手に上がり下がりする）
    this.drawbridge.reset(mode === 'rampage' ? 12 : Infinity);
    this.drawbridge.auto = mode === 'rampage';
    this.bus.tuning = { brake: mods.brakeMult, speed: mods.speedMult, accel: mods.accelMult };
    const detour = this._applySchedule(new Set(closures.flatMap((c) => c.seg.tiles)));
    if (intro) courseSchedule(this.stops, course).forEach((t, k) => (this.stops[course[k]].scheduled = t));
    const lastStop = this.stops[this.stops.length - 1];
    const rampage = mode === 'rampage';
    this.run = {
      t: 0,
      mode,
      mods,
      daily,
      course,
      stops: this.stops.map((s) => {
        const off = !rampage && !course.includes(s.index);
        const base = rampage || off ? 0 : s.terminal ? 0 : Math.round(s.wait * mods.waitMult);
        return { status: off ? 'off' : 'pending', arrival: null, result: null, boarded: 0, dwell: 0, elapsed: 0, base, shown: base, stolen: 0 };
      }),
      next: 0,
      onboard: 0,
      fare: 0,
      bonus: 0,
      combo: 0,
      maxCombo: 0,
      skill: 0,
      maki: 0,
      makiLegs: 0,
      depT: 0,
      tips: 0,
      pita: { perfect: 0, great: 0, good: 0, miss: 0 },
      hurry: planHurry(this.stops, rnd, mods.hurry),
      hurryDone: 0,
      rivalAt: planRivals(this.stops, rnd, mods.rivals),
      rivalWins: 0,
      rivalLosses: 0,
      closures,
      blocked: new Set(closures.flatMap((c) => c.seg.tiles)),
      crossingFines: 0,
      crossOk: 0, // 踏切で一時停止して渡った回数
      crossSkips: 0, // 一時停止しなかった回数
      tickets: 0, // パトカーに見られた一時停止違反（御用でまとめて払う。振り切れば帳消し）
      crStopped: null,
      crApproach: null,
      crossPlan: [],
      policeRnd: seededRandom((seed ^ 0x3d4f11) >>> 0), // 通報されるかどうか（挑戦状の相手とも同じ）
      rampage: rampage ? { points: 0, chain: 0, lastHitT: -99, maxChain: 0, destroyed: 0, lastKind: '' } : null,
      ledger: new PenaltyLedger(),
      limit: rampage ? RAMPAGE.seconds : lastStop.scheduled + (intro ? INTRO.timeLimitMarginSec : RULES.timeLimitMarginSec),
      impactCd: 0,
      countdown: 3.4,
      lastCount: 4,
      serving: -1,
      terminalHold: 0,
      finished: false,
      resets: 0,
      maxSpeed: 0,
      brakeCd: 0,
      hardBrakeT: 0,
      brakeWarned: 0,
      stillT: 0,
      voiceCd: 0,
      fastCd: 0,
      chimed: new Set(),
      alleys: new Set(),
      driftT: 0,
      driftCur: 0,
      driftGap: 0,
      driftBonus: 0,
      tougeDrift: 0,
      driftCount: 0,
      smokeDT: 0,
      boost: mode === 'rampage' ? 1 : BOOST.start,
      boosting: false,
      boostPrev: false,
      boostT: 0,
      nearMiss: 0,
      heat: 0,
      stars: 0,
      chase: null,
      policeOn: mods.police !== false,
      policeCd: 0,
      busted: 0,
      escapes: 0,
      stuckT: 0,
      exhaustT: 0,
      dustT: 0,
      warned: false,
      lastTick: -1,
      unlocked: [],
      recorder: new GhostRecorder(),
      rnd,
      seed,
      vs,
      bridgeArmed: true,
      bridgeShift: 0,
      jump: null,
      jumps: 0,
      bestJump: 0,
      splashT: 0,
      bridgeJumps: 0,
    };
    // 区間ごとの想定走行時間（巻きボーナス用。通行止めの遠回りも含める）
    course.forEach((i, k) => {
      const ps = k ? this.stops[course[k - 1]] : null;
      const s = this.stops[i];
      const p = legPath(ps, s, this.run.blocked) || legPath(ps, s, this.run.blocked, true) || legPath(ps, s);
      this.run.stops[i].legPlan = legSeconds(p, s);
    });
    // 順路で渡る踏切と、見張りのパトカーがいる踏切
    this.run.crossPlan = this._planCrossings(this.run, mods);
    // 個性のある乗客（VIP・修学旅行の団体・スリル好き）
    this.run.specials = rampage ? [] : planSpecials(this.stops, rnd, mods, this.run.hurry.map((h) => h.from));
    for (const sp of this.run.specials) {
      const st = this.run.stops[sp.from];
      if (sp.type === 'school') {
        st.base += SPECIAL.schoolCount;
        st.shown = st.base;
      }
    }
    this.police.stop();
    // 天気と時間帯（入門コースは晴れ。日替わりは全員同じ）
    const wq = this.debug.weather;
    let weather = wq && WEATHERS[wq] ? wq : mods.weather || (intro ? 'day' : ROUTE.weather ? ROUTE.weather[Math.floor(rnd() * ROUTE.weather.length)] : pickWeather(rnd));
    if (vs && WEATHERS[vs.w]) weather = vs.w;
    this.run.weather = weather;
    this.atmo.set(weather, this.q.fogFar);
    const wg = weatherGrip(weather);
    this.bus.tuning.grip = wg.grip;
    this.bus.tuning.brake *= wg.brake;
    this.passengers.populate(this.stops, this.run.stops.map((x) => x.base));
    for (const sp of this.run.specials) {
      const colors = { vip: '#151515', school: '#1d2a5c', thrill: '#ff3d9a' };
      this.passengers.tint(sp.from, sp.type === 'school' ? SPECIAL.schoolCount : 1, colors[sp.type]);
    }
    this._updateSpecialMarkers();
    if (this.autopilot) this.autopilot.blocked = this.run.blocked;
    this.rival.blocked = this.run.blocked;
    this._updateHurryMarkers();
    this.effects.clear();
    if (vs) this.ghost.setData(challengeGhost(vs), { name: vs.n || '挑戦者' });
    else this.ghost.setData(mode === 'normal' && this.settings.ghost !== false ? loadGhost(ROUTE.id) : null);
    this.bus.setOnboard(0, RULES.capacity);
    // デバッグ: 途中の停留所から開始
    const from = this.debug.startStop | 0;
    if (!rampage && !intro && from > 0 && from < this.stops.length) {
      const ps = this.stops[from - 1];
      const hd = { N: Math.PI / 2, S: -Math.PI / 2, E: 0, W: Math.PI }[ps.curb];
      this.bus.reset(ps.zone.cx, ps.zone.cz, hd);
      for (let k = 0; k < from; k++) this.run.stops[k].status = 'done';
      this.run.next = from;
      this.run.t = this.stops[from - 1].scheduled;
      this.run.depT = this.run.t;
    }
    this._startClips();
    this.state = 'countdown';
    this.hud.show(true);
    this.hud.setMode(mode, daily);
    this.ui.showScreen(null);
    this._setMarker(rampage ? null : this.stops[this.run.next]);
    this.audio.stopBgm(0.5);
    this.audio.startEngine();
    this.audio.play('count');
    if (rampage) this.audio.say('暴走モード。2分間、好きなだけ壊してください。');
    else this.audio.say('ご乗車ありがとうございます。このバスは、げんかいえき行きです。');
    // 本日の運行情報
    if (!rampage) {
      const info = [];
      if (daily) info.push(`日替わり：${daily.picks.map((p) => p.name).join('＋')}`);
      if (closures.length) info.push(`工事で通行止め ${closures.length} か所（地図の ✕）${detour > 0 ? `・時刻表を ${detour} 秒延長` : ''}`);
      // 発車直後は画面がにぎやかなので、最初の停留所で止まっている間に知らせる
      this.run.infoQueue = info;
    }
    this._camSnap = true;
  }

  // ---------------- ハイライト動画 ----------------
  _clipsWanted() {
    if (this.debug.capture || !clipsSupported()) return false;
    const s = this.settings.clips || 'auto';
    if (s === 'off') return false;
    if (s === 'on') return true;
    // 自動：PC（マウス操作）だけ。スマホは重くなりやすいので録らない
    return !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  }

  _startClips() {
    this.lastClips = [];
    this._bestShot = null;
    this._shotReq = null;
    if (this.clips) this.clips.stop();
    if (!this._clipsWanted()) {
      this.clips = null;
      return;
    }
    if (!this.clips) {
      const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      this.clips = new ClipRecorder({ audioStream: this.audio.captureStream(), width: coarse ? 640 : 854, height: coarse ? 360 : 480, recorders: coarse ? 1 : 2 });
    }
    this.clips.start(performance.now() / 1000);
  }

  /** 見せ場（score が高いものほど残る） */
  _highlight(label, score, tail, shotDelay = 0.15, kind = label) {
    if (this.state !== 'playing') return;
    const now = performance.now() / 1000;
    if (this.clips) this.clips.highlight(label, score, now, tail, kind);
    if (!this._bestShot || score > this._bestShot.score) {
      if (!this._shotReq || score > this._shotReq.score) this._shotReq = { score, at: now + shotDelay };
    }
  }

  /** コースで i の次に回る停留所 */
  _nextInCourse(i) {
    const c = this.run.course;
    const k = c.indexOf(i);
    return k >= 0 && k + 1 < c.length ? c[k + 1] : this.stops.length - 1;
  }

  /** 通行止めで遠回りになる区間は、その分だけ時刻表を後ろにずらす（戻り値：延長した秒数） */
  _applySchedule(blocked) {
    let add = 0;
    this.stops.forEach((s, i) => {
      if (s.baseScheduled == null) s.baseScheduled = s.scheduled;
      if (blocked.size) {
        const ps = this.stops[i - 1];
        const a = legPath(ps, s);
        const b = legPath(ps, s, blocked) || legPath(ps, s, blocked, true);
        if (a && b) add += Math.max(0, legSeconds(b, s) - legSeconds(a, s));
      }
      s.scheduled = s.baseScheduled + Math.round(add / 5) * 5;
    });
    return Math.round(add / 5) * 5;
  }

  _rebuildProps(extra = []) {
    // 前回の破損状態をリセット
    for (const m of this.props.meshes) {
      this.scene.remove(m);
      m.geometry.dispose();
      m.dispose();
    }
    this.props.material.dispose();
    this.props.atlas.dispose();
    this._makeProps(extra);
  }

  _makeProps(extra = []) {
    // 工事の通行止めなど、その運行だけの小物を足す
    const spawns = {};
    for (const [k, v] of Object.entries(this.city.spawns)) spawns[k] = v.slice();
    for (const e of extra) (spawns[e.type] || (spawns[e.type] = [])).push({ x: e.x, z: e.z, rot: e.rot || 0, variant: 0 });
    this.props = new Props(this.scene, spawns, { onHit: (it, t) => this._onPropHit(it, t), shadows: this.q.shadows });
    this.props.onSplash = (it) => {
      this.audio.play('splash');
      this.effects.splash(it.x, it.z);
      this._floatWorld(it.x, -1, it.z, 'ドボン！', 'splash');
      if (this.state === 'playing') {
        this._voice('splash');
        this._unlock('dobon');
        this._highlight('ドボン！', 70, 4, 0.6);
      }
    };
  }

  pause() {
    if (this.state !== 'playing' && this.state !== 'countdown') return;
    this._pausedFrom = this.state;
    this.state = 'paused';
    this.input.releaseAll();
    this.audio.duck(true);
    this.audio.play('ui_pause');
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    this.ui.showScreen('pause');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = this._pausedFrom || 'playing';
    this.audio.resume();
    this.audio.duck(false);
    this.ui.showScreen(null);
    this._last = performance.now();
  }

  toTitle() {
    this.state = 'title';
    if (this.clips) this.clips.stop();
    this.audio.stopEngine();
    this.audio.duck(false);
    this.audio.playBgm('title');
    this.effects.clear();
    this.ghost.setData(null);
    this.hud.show(false);
    this.hud.hideBig();
    this.hud.dwell(null);
    this._rebuildProps();
    this._resetWorld();
    this.ui.showScreen('title');
  }

  _finish(reason) {
    const run = this.run;
    if (!run || run.finished) return;
    run.finished = true;
    this.state = 'result';
    this.police.stop();
    this.hud.chased(false);
    this.audio.stopEngine();
    this.audio.stopBgm(0.3);
    this.ghost.setData(null);
    this.hud.dwell(null);
    this.hud.pitaGuide(null);
    this.hud.crossGuide(null);
    this.hud.speedLines(0);
    const allStops = reason === 'clear' && run.stops.every((s) => s.status === 'done' || s.status === 'off');
    const ledger = run.ledger;
    const damage = ledger.total((it) => ['cone', 'sign', 'guardrail', 'car'].includes(it.kind));
    const other = ledger.total((it) => ['reset', 'impact', 'brake', 'crossing', 'crossStop', 'train', 'vip', 'police', 'splash'].includes(it.kind));
    const score = run.rampage
      ? { total: run.rampage.points, fare: 0, onTimeBonus: 0, skillBonus: 0, tips: 0, allStopsBonus: 0, damage: 0, other: 0 }
      : computeScore({ fare: run.fare, onTimeBonus: run.bonus, skillBonus: run.skill, makiBonus: run.maki, tips: run.tips, allStops, damage, other });
    // 本線以外の路線は短いので、ランクの基準も路線に合わせる
    const routeRanks = ROUTE.rankScale !== 1 ? RANKS.map((x) => ({ ...x, min: Math.round((x.min * ROUTE.rankScale) / 1000) * 1000 })) : undefined;
    const rank = rankFor(score.total, run.rampage ? RAMPAGE.ranks : run.mode === 'intro' ? INTRO.ranks : routeRanks);
    const result = {
      reason,
      mode: run.mode,
      modeLabel: MODES[run.mode].label,
      route: ROUTE.id,
      routeName: ROUTE.name,
      // 自己ベストは路線ごと
      bestKey: ROUTE.id === 'main' ? run.mode : `${run.mode}:${ROUTE.id}`,
      daily: run.daily ? { key: run.daily.key, picks: run.daily.picks.map((p) => ({ icon: p.icon, name: p.name })) } : null,
      rampage: run.rampage ? { ...run.rampage, busted: run.busted, escapes: run.escapes } : null,
      maxCombo: run.maxCombo,
      makiLegs: run.makiLegs,
      driftCount: run.driftCount,
      driftBonus: run.driftBonus,
      tougeDrift: run.tougeDrift,
      chainHits: run.chainHits || 0,
      specials: run.specials.map((sp) => ({ type: sp.type, state: sp.state, mood: Math.round(sp.mood), thrill: Math.floor(sp.thrill) })),
      specialTips: run.specialTips || 0,
      nearMiss: run.nearMiss,
      boostSec: Math.round(run.boostT),
      pita: { ...run.pita },
      hurry: { done: run.hurryDone, total: run.hurry.length },
      rival: { wins: run.rivalWins, losses: run.rivalLosses },
      ...score,
      rank: rank.rank,
      comment: rank.comment,
      stopsServed: run.stops.filter((s) => s.status === 'done').length,
      // このコースで回った停留所だけ（入門コースは 5 か所）
      stops: this.stops.filter((s) => run.stops[s.index].status !== 'off').map((s) => {
        const i = s.index;
        return {
          name: s.name,
          scheduled: RULES.startClockSec + s.scheduled,
          arrival: run.stops[i].arrival != null ? RULES.startClockSec + run.stops[i].arrival : null,
          delay: run.stops[i].result ? run.stops[i].result.delay : null,
          onTime: !!(run.stops[i].result && run.stops[i].result.onTime),
          board: run.stops[i].result ? run.stops[i].result.board : 0,
          lost: run.stops[i].result ? run.stops[i].result.lost : run.stops[i].base,
          stolen: run.stops[i].stolen,
          pita: run.stops[i].pita || null,
          status: run.stops[i].status,
          terminal: !!s.terminal,
        };
      }),
      counts: {
        cone: ledger.count('cone', !run.rampage),
        sign: ledger.count('sign', !run.rampage),
        guardrail: ledger.count('guardrail', !run.rampage),
        car: ledger.count('car', !run.rampage),
        impact: ledger.count('impact'),
        reset: ledger.count('reset'),
        brake: ledger.count('brake'),
        crossing: ledger.count('crossing'),
        crossStop: ledger.count('crossStop'),
        train: ledger.count('train'),
        vip: ledger.count('vip'),
        police: ledger.count('police'),
        splash: ledger.count('splash'),
      },
      splashFine: ledger.total((it) => it.kind === 'splash'),
      jumps: run.jumps,
      bestJump: Math.round(run.bestJump),
      bridgeJumps: run.bridgeJumps,
      weather: run.weather,
      vipFine: ledger.total((it) => it.kind === 'vip'),
      policeFine: ledger.total((it) => it.kind === 'police'),
      damageByKind: {
        cone: ledger.total((it) => it.kind === 'cone'),
        sign: ledger.total((it) => it.kind === 'sign'),
        guardrail: ledger.total((it) => it.kind === 'guardrail'),
        car: ledger.total((it) => it.kind === 'car'),
      },
      crossingFine: ledger.total((it) => it.kind === 'crossing'),
      crossStopFine: ledger.total((it) => it.kind === 'crossStop'),
      crossOk: run.crossOk,
      crossSkips: run.crossSkips,
      time: run.t,
      maxSpeedKmh: Math.round(run.maxSpeed * 3.6),
    };
    // ゴースト対戦の結果
    if (run.vs) {
      result.vs = { name: run.vs.n || '挑戦者', score: run.vs.sc, rank: run.vs.rk, win: result.total > run.vs.sc, diff: result.total - run.vs.sc };
      if (result.vs.win) this._unlock('vswin', false);
    }
    // この走りを挑戦状にする（通常運行・日替わり。名前はあとから URL に足す）
    this.lastVsCode = null;
    if ((run.mode === 'normal' || run.mode === 'daily') && run.recorder.data.length > 30) {
      const meta = {
        r: ROUTE.id,
        m: run.mode,
        s: run.seed,
        d: run.daily ? run.daily.key : undefined,
        w: run.weather,
        sc: result.total,
        rk: result.rank,
        t: Math.round(run.t * 10) / 10,
        a: run.stops.map((st) => (st.arrival != null ? Math.round(st.arrival * 10) / 10 : null)),
        // 各停留所に着いた時点のスコア（道中のスコア差の表示用）
        p: run.stops.map((st) => (st.scoreAt != null ? Math.round(st.scoreAt / 10) * 10 : null)),
      };
      encodeChallenge(meta, thinGhost(run.recorder.data)).then((code) => {
        if (this.lastResult === result) {
          this.lastVsCode = code;
          this.ui.vsReady && this.ui.vsReady(true);
        }
      });
    }
    // 自己ベストならゴーストを保存（通常運行のみ。storage 側でベスト判定する前に比較）
    const prevBest = loadBest(result.bestKey, run.daily && run.daily.key);
    result.isBest = !prevBest || result.total > prevBest.total;
    if (result.isBest && !this.autopilot && run.mode === 'normal' && !run.vs) run.recorder.save(result.total, ROUTE.id);
    if (run.rampage && run.rampage.points >= 100000) this._unlock('rampage', false);
    if (run.mode === 'daily' && reason === 'clear') this._unlock('daily', false);
    if (run.mode === 'normal' && reason === 'clear' && ROUTE.id === 'night') this._unlock('nightline', false);
    if (run.mode === 'normal' && reason === 'clear' && ROUTE.id === 'touge') this._unlock('touge', false);
    // 実績
    for (const id of achievementsForResult(result)) this._unlock(id, false);
    result.unlocked = run.unlocked.map(achievementById).filter(Boolean);
    this.lastResult = result;
    if (this.clips && this.clips.active) {
      const rec = this.clips;
      rec.finish(performance.now() / 1000).then((clips) => {
        if (this.lastResult !== result) return;
        this.lastClips = clips.slice();
        this.ui.showClips(this.lastClips);
      });
      rec.onChange = (clips) => this.lastResult === result && this.ui.showClips((this.lastClips = clips.slice()));
    } else this.lastClips = [];
    this.rival.stop();
    if (reason === 'clear' || reason === 'rampage') {
      this.audio.jingle('clear');
      if (reason === 'clear') this.audio.say('終点、げんかいえきです。ご乗車ありがとうございました。');
      this.effects.confetti(this.bus.x, 8, this.bus.z, 70);
    } else this.audio.jingle('timeout');
    if (reason === 'rampage') this.hud.big('そこまで！', `破壊点 ${run.rampage.points.toLocaleString()}`, 2.2, 'go');
    else this.hud.big(reason === 'clear' ? '終点到着！' : '時間切れ…', reason === 'clear' ? 'おつかれさまでした' : '運行打ち切り', 2.2, reason === 'clear' ? 'good' : 'bad');
    setTimeout(() => {
      if (this.state === 'result' && this.lastResult === result) {
        this.hud.show(false);
        this.ui.showResult(result);
      }
    }, 2600);
  }

  // ---------------- イベント ----------------
  _onPropHit(it, t) {
    const run = this.run;
    this._propSfx(it);
    this.effects.hitProp(it.type, it.x, it.y, it.z, this.bus.vx * 0.5, this.bus.vz * 0.5);
    if (!run || this.state !== 'playing' || it.noCharge) return;
    this._addBoost(BOOST.prop);
    this._rough('prop');
    this._heat(POLICE.prop);
    const p = PENALTY[it.kind.cls];
    if (run.rampage) {
      if (run.ledger.charge(it.id, it.kind.cls, p.amount, it.kind.label, run.t)) this._rampageHit(RAMPAGE.points[it.kind.cls] ?? p.amount, it.kind.label, it.x, it.z, it.kind.cls);
      return;
    }
    let amount = p.amount * run.mods.fineMult;
    // ガードレールは続けてこすっても 1 回の接触につき 1 区画分だけ
    let sameRail = false;
    if (it.kind.cls === 'guardrail') {
      sameRail = run.t - (run.railT ?? -99) < 1.5;
      run.railT = run.t;
      if (sameRail) amount = 0;
    }
    if (run.ledger.charge(it.id, it.kind.cls, amount, it.kind.label, run.t)) {
      if (!sameRail) this._floatWorld(it.x, 1.5, it.z, `−¥${amount.toLocaleString()} ${it.kind.label}`, 'fine');
      if (it.kind.cls === 'guardrail') {
        this.cam.shake = Math.max(this.cam.shake, 0.35);
        this._voice('rail');
      } else this._voice('hit', 0.5);
      this._hint('penalty');
    }
  }

  _propSfx(it) {
    const key = { cone: 'cone', pot: 'pot', sign: 'sign', board: 'board', nobori: 'nobori', barricade: 'board', guardrail: 'guardrail' }[it.type] || 'cone';
    this.audio.play(key, { volume: key === 'cone' ? 0.7 : 0.85, rate: 0.94 + Math.random() * 0.12, max: 3 });
  }

  _onCarHit(car, t, chain = false) {
    const run = this.run;
    const bus = this.bus;
    this.audio.play('car', { volume: chain ? 0.75 : 1, max: 3 });
    this.audio.play('glass', { volume: 0.55, delay: 0.03, max: 3 });
    this.effects.carCrash(car.x, car.z, (chain ? car.vx : bus.vx) * 0.4, (chain ? car.vz : bus.vz) * 0.4);
    if (!chain) {
      // 速いほど大きく揺れて、画面が一瞬広がる。ヒットストップ（一瞬スローモーション）
      this.cam.shake = Math.max(this.cam.shake, Math.min(1.6, 0.5 + bus.speed * 0.035));
      if (bus.speed > 12) this.cam.punch = Math.min(1.4, bus.speed / 22);
      this.slowmo = bus.speed > 22 ? 0.6 : 0.45;
      // 時速 70km 以上でぶつけると、バスも跳ねる
      if (bus.speed > 19.5 && !bus.airborne) bus.knock(0, 0, Math.min(6.5, 2.2 + (bus.speed - 19.5) * 0.35), (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 0.8);
    }
    if (!run || this.state !== 'playing') return;
    this._addBoost(BOOST.car);
    if (!chain) this._rough('crash');
    this._heat(chain ? POLICE.chain : POLICE.crash);
    if (chain) {
      run.chainHits = (run.chainHits || 0) + 1;
      this._unlock('chain');
      this._highlight('玉突き事故', 55, 3.5, 0.3, 'chain');
    } else this._voice('car');
    this._highlight('他の車に激突', run.rampage ? 25 : 40, 3.5, 0.3);
    car.gen = (car.gen || 0) + 1;
    const id = `${car.id}#${car.gen}`;
    if (run.rampage) {
      if (run.ledger.charge(id, 'car', PENALTY.car.amount, PENALTY.car.label, run.t)) this._rampageHit(RAMPAGE.points.car, '他車', car.x, car.z, 'car');
      return;
    }
    const amount = PENALTY.car.amount * run.mods.fineMult;
    if (run.ledger.charge(id, 'car', amount, PENALTY.car.label, run.t)) {
      // 玉突きは「玉突き！」だけを出す（何台も重なって画面が埋まらないように）
      if (chain) this._floatWorld(car.x, 3, car.z, `玉突き！ −¥${amount.toLocaleString()}`, 'fine big');
      else {
        this._floatWorld(car.x, 2, car.z, `−¥${amount.toLocaleString()} 他車に衝突！`, 'fine big');
        this.hud.toast(`他車に衝突！ 罰金 ¥${amount.toLocaleString()}`, 'bad');
      }
    }
  }

  _floatWorld(x, y, z, text, kind) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return;
    const sx = (v.x * 0.5 + 0.5) * this.viewW;
    const sy = (-v.y * 0.5 + 0.5) * this.viewH;
    this.hud.floatText(Math.max(60, Math.min(this.viewW - 60, sx)), Math.max(60, Math.min(this.viewH - 60, sy)), text, kind);
  }

  resetBus() {
    const run = this.run;
    if (this.state !== 'playing' || !run) return;
    if (run.serving >= 0) return;
    const spot = this._findResetSpot();
    if (!spot) return;
    this.bus.reset(spot.x, spot.z, spot.h);
    this.bus.load = run.onboard / RULES.capacity;
    run.ledger.chargeEvent('reset', RULES.resetPenalty, '路面復帰', run.t);
    run.resets++;
    this.hud.toast(`路面へ復帰（ペナルティ ¥${RULES.resetPenalty.toLocaleString()}）`, 'bad');
    this.audio.play('reset');
    this.effects.dust(spot.x, spot.z, 6, ['#ffffff', '#dff4ff']);
    this._camSnap = true;
  }

  _findResetSpot() {
    const bc = Math.floor(this.bus.x / TILE), br = Math.floor(this.bus.z / TILE);
    const isHRow = (r) => Object.values(H_ROADS).some(([a, b]) => r === a || r === b);
    const isVCol = (c) => Object.values(V_ROADS).some(([a, b]) => c === a || c === b);
    const snap = (h) => Math.round(h / (Math.PI / 2)) * (Math.PI / 2);
    let best = null;
    for (let rad = 0; rad < 12 && !best; rad++) {
      for (let r = br - rad; r <= br + rad; r++) {
        for (let c = bc - rad; c <= bc + rad; c++) {
          if (Math.max(Math.abs(r - br), Math.abs(c - bc)) !== rad) continue;
          const t = tileAt(c, r);
          if (!isDrivableType(t)) continue;
          let axis; // 'x' = 東西
          if (t === T.ALLEY) {
            const a = ALLEYS.find((al) => c >= al.rect[0] && c <= al.rect[2] && r >= al.rect[1] && r <= al.rect[3]);
            axis = a && a.rect[0] === a.rect[2] ? 'z' : 'x';
          } else if (isHRow(r) && !isVCol(c)) axis = 'x';
          else if (isVCol(c) && !isHRow(r)) axis = 'z';
          else axis = Math.abs(Math.sin(this.bus.h)) > 0.7 ? 'x' : 'z';
          let h;
          if (axis === 'x') h = Math.sin(this.bus.h) >= 0 ? Math.PI / 2 : -Math.PI / 2;
          else h = Math.cos(this.bus.h) >= 0 ? 0 : Math.PI;
          if (t === T.PLAZA) h = snap(this.bus.h);
          const x = (c + 0.5) * TILE, z = (r + 0.5) * TILE;
          // 前後のタイルも走行可能であること
          const fx = Math.round(Math.sin(h)), fz = Math.round(Math.cos(h));
          if (!isDrivableType(tileAt(c + fx, r + fz)) || !isDrivableType(tileAt(c - fx, r - fz))) continue;
          const d = Math.hypot(x - this.bus.x, z - this.bus.z);
          if (!best || d < best.d) best = { x, z, h, d };
        }
      }
    }
    return best;
  }

  // ---------------- メインループ ----------------
  _loop(now) {
    requestAnimationFrame(this._loop);
    const cap = this.q.fpsCap;
    if (cap && now - this._lastRender < 1000 / cap - 3) return;
    this._lastRender = now;
    let dt = (now - this._last) / 1000;
    this._last = now;
    if (dt > 0.1) dt = 0.1;
    if (dt < 0) dt = 0;
    if (this.debug.fixedFrame) dt = this.debug.fixedFrame;
    this.frame(dt);
  }

  frame(dt) {
    const inp = this.input;
    if (this.debug.timescale) dt *= this.debug.timescale;
    // ヒットストップ
    const realDt = dt;
    if (this.slowmo > 0) {
      this.slowmo -= realDt;
      dt *= 0.3;
    } else if (this.airSlow > 0) {
      // 大ジャンプの頂上付近はスロー（横からのカメラで高さを見せる）
      this.airSlow -= realDt;
      dt *= 0.45;
    }
    if (inp.consume('Escape') || inp.consume('KeyP')) {
      if (this.state === 'paused') this.resume();
      else this.pause();
    }
    if (inp.consume('KeyR')) this.resetBus();
    if (inp.consume('KeyM')) this.ui.toggleMinimap();
    if (inp.consume('KeyH') && this.state === 'playing') this.audio.play('horn', { max: 1 });

    if (this.state !== 'paused') {
      this.time += dt;
      this._acc += dt;
      let steps = 0;
      const maxSteps = this.debug.timescale ? 2000 : 24;
      while (this._acc >= PHYSICS_DT && steps < maxSteps) {
        this._step(PHYSICS_DT);
        this._acc -= PHYSICS_DT;
        steps++;
      }
      if (steps >= maxSteps) this._acc = 0;
    }
    const alpha = this.state === 'paused' ? 1 : this._acc / PHYSICS_DT;
    const pose = this.bus.sync(alpha);
    this.traffic.sync(alpha);
    this.passengers.update(this.state === 'paused' ? 0 : dt, this.time);
    if (this.state !== 'paused') this.effects.update(dt);
    this.ghost.update(this.run ? this.run.t : 0, this.state === 'playing' || this.state === 'paused', pose.x, pose.z);
    this._updateCamera(realDt, pose);
    this._updateMarker(dt);
    this.sky.update(this.camera);
    const so = this.atmo.sunOffset || [-60, 110, 40];
    if (this.q.shadows) {
      this.sun.position.set(pose.x + so[0], so[1], pose.z + so[2]);
      this.sun.target.position.set(pose.x, 0, pose.z);
    }
    const rb = this.rival.state !== 'off' ? this.rival.bus : null;
    const pc = this.police.group.visible ? { x: this.police.x, y: this.police.y, z: this.police.z, h: this.police.h, len: 4.8, wid: 1.8, hy: 0.65 } : null;
    this.atmo.update(this.state === 'paused' ? 0 : dt, this.camera, this.bus, this.traffic.cars, [rb && { x: rb.x, y: rb.gy || 0, z: rb.z, h: rb.h }, pc]);
    this._updateThunder(dt);
    if (this.run && (this.state === 'playing' || this.state === 'countdown' || this.state === 'paused')) this._updateHud();
    this.renderer.render(this.scene, this.camera);
    if (this.clips && this.clips.active) this.clips.frame(this.renderer.domElement, performance.now() / 1000);
    // シェア画像の背景用：いちばんの見せ場の画面を写しておく（描画の直後でないと WebGL の画面は読めない）
    if (this._shotReq && performance.now() / 1000 >= this._shotReq.at) {
      const src = this.renderer.domElement;
      try {
        const c = document.createElement('canvas');
        c.width = 960;
        c.height = Math.round((960 * src.height) / src.width);
        c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
        this._bestShot = { score: this._shotReq.score, canvas: c };
      } catch (_) {
        /* 写せなければ結果画面の画面を使う */
      }
      this._shotReq = null;
    }
    inp.endFrame();
  }

  _step(dt) {
    const run = this.run;
    const playing = this.state === 'playing';
    let input = { throttle: false, brake: false, steer: 0, handbrake: false };
    if (playing) {
      if (this.autopilot) {
        // 暴走モードでは停留所を順にめぐって街を走り回る
        const target = run.rampage ? this.stops[(1 + Math.floor(run.t / 14)) % this.stops.length] : run.stops[run.next] ? this.stops[run.next] : this.stops[this.stops.length - 1];
        input = this.autopilot.drive(this.bus, target, dt);
      } else input = this.input.drive();
      // 乗降中はドアが開いているので発車できない。御用の直後も少しのあいだ止められる
      if (run.serving >= 0 || (run.bustHold || 0) > run.t) input = { throttle: false, brake: false, steer: input.steer, handbrake: false, hold: true };
    } else if (this.state === 'countdown' || this.state === 'title' || this.state === 'result') {
      input.hold = true;
    }
    // 限界突破ブースト
    if (run && playing) this._updateBoost(dt, input);
    else this.bus.boosting = false;

    this.railway.update(dt);
    this.drawbridge.update(dt);
    const trainBoxes = this.railway.boxes();
    const rivalOn = run && this.rival.state !== 'off';
    const env = {
      staticHash: this.staticHash,
      cars: rivalOn || this.police.proxy.solid ? [...this.traffic.cars, ...(rivalOn ? [this.rival.proxy] : []), ...(this.police.proxy.solid ? [this.police.proxy] : [])] : this.traffic.cars,
      props: this.props,
      boxes: trainBoxes,
      t: run ? run.t : 0,
      onCarHit: (car, bus, hit) => {
        if (!playing) return;
        if (car.isRival) this._onRivalBump(hit);
        else if (car.isPolice) this._onPoliceHit(hit);
        else this.traffic.handleBusHit(car, bus, hit, run.t);
      },
      onBoxHit: (b) => playing && this._onTrainHit(b),
    };
    this.bus.lastImpactJ = 0;
    this._rivalBumped = false;
    const res = this.bus.step(dt, input, env);
    this.traffic.update(dt, this.bus, this.props);
    this.props.update(dt);
    // ライバルのバス（他車・電車とはぶつかるが、罰金はなし）
    if (rivalOn && playing) {
      const ev = this.rival.step(dt, { staticHash: this.staticHash, cars: this.traffic.cars, boxes: trainBoxes, t: run.t, onCarHit: () => {} }, this.props);
      if (ev === 'arrived') this._onRivalArrive();
    }
    if (run && playing) this._updatePolice(dt);

    if (this.state === 'countdown') {
      run.countdown -= dt;
      const n = Math.ceil(run.countdown - 0.4);
      if (n !== run.lastCount && n >= 0) {
        run.lastCount = n;
        if (n > 0) {
          const w = WEATHERS[run.weather] || WEATHERS.day;
          this.hud.big(String(n), run.weather && run.weather !== 'day' ? `${w.icon} ${w.label}${w.note ? '：' + w.note : ''}` : '発車準備', 0.9, 'count');
        } else {
          if (run.rampage) this.hud.big('暴走開始！', '違う物を続けて壊すと倍率アップ', 1.6, 'go');
          else this.hud.big('発車オーライ！', `${run.course.indexOf(run.next) + 1}番 ${this.stops[run.next].name} へ`, 1.4, 'go');
          this.audio.play('go', { volume: 0.8 });
          this.audio.playBgm('drive', { fade: 1.2 });
          this.state = 'playing';
          this._hint('start');
          if (run.closures.length) setTimeout(() => this.run === run && this._hint('closure'), 9000);
        }
      }
      return;
    }
    if (!playing) return;

    run.t += dt;
    run.maxSpeed = Math.max(run.maxSpeed, this.bus.speed);
    const bus = this.bus;
    const skidding = (bus.slip > 2.6 && bus.speed > 4) || (bus.decel > 9.5 && bus.speed > 5) || (bus.handbrake && bus.speed > 4) || bus.drifting;
    this.audio.updateEngine(bus.speed, input.throttle, skidding ? Math.min(1, bus.speed / 12) : 0);
    this.audio.updateRail(this.railway.nearestWarn(bus.x, bus.z), this.railway.nearestTrain(bus.x, bus.z));
    // 跳ね橋の鐘（ゴーン、ゴーン…）：鳴っている間、0.8 秒ごとに少し音程を変えて打つ
    const bd = this.drawbridge.bellDist(bus.x, bus.z);
    if (bd < 200) {
      run.bellT = (run.bellT || 0) - dt;
      if (run.bellT <= 0) {
        run.bellT = 0.8;
        run.bellK = !run.bellK;
        const v = bd <= 25 ? 1 : Math.pow(1 - (bd - 25) / 175, 1.6);
        this.audio.play('bell', { volume: 0.55 * v, rate: run.bellK ? 1 : 0.94, max: 3 });
      }
    }
    run.recorder.sample(dt, bus.x, bus.z, bus.h);

    // 衝撃で乗客転倒
    run.impactCd -= dt;
    if (this._rivalBumped) res.impact = 0;
    if (res.impact > 1.8 && (run.roughCd || 0) < run.t) {
      run.roughCd = run.t + 1;
      this._rough('impact');
    }
    if (res.impact > 1.8) {
      this.audio.play('wall', { volume: Math.min(1, 0.35 + res.impact * 0.06), max: 2 });
      this.cam.shake = Math.max(this.cam.shake, Math.min(0.8, res.impact * 0.06));
      this.effects.dust(bus.x + Math.sin(bus.h) * 4, bus.z + Math.cos(bus.h) * 4, 3, ['#c9c4b6', '#b5ada0']);
    }
    if (res.impact * 3.6 >= RULES.impactSpeedKmh && run.onboard > 0 && run.impactCd <= 0) {
      run.impactCd = 2;
      run.ledger.chargeEvent('impact', RULES.impactPenalty, '乗客転倒', run.t);
      this.hud.toast(`激突！ 乗客が転倒 −¥${RULES.impactPenalty}`, 'bad');
      this.audio.play('fall', { volume: 0.8 });
    }

    // 急ブレーキ（強く長く踏んだまま高速から減速）
    run.brakeCd -= dt;
    if (bus.decel > RULES.suddenBrakeDecel && bus.speed * 3.6 > RULES.suddenBrakeKmh && run.onboard > 0) run.hardBrakeT += dt;
    else run.hardBrakeT = 0;
    if (run.hardBrakeT > RULES.suddenBrakeSec && run.brakeCd <= 0) {
      run.brakeCd = 4;
      if (run.brakeWarned < RULES.suddenBrakeFreeWarnings) {
        run.brakeWarned++;
        this.hud.toast('急ブレーキ注意！ 早めに軽く踏もう（次から −¥300）', 'warn');
      } else {
        run.ledger.chargeEvent('brake', RULES.suddenBrakePenalty, '急ブレーキ', run.t);
        this.hud.toast(`急ブレーキ！ 乗客がよろけた −¥${RULES.suddenBrakePenalty}`, 'bad');
      }
      this._voice('brake', 1, true);
      this._hint('brake');
      this._rough('brake');
    }

    this._updateDrivingFx(dt, input, skidding);
    this._updateCrossing(dt);
    this._updateBridge(dt);
    this._updateJump(dt);
    if (this._pendingHint && !bus.airborne) {
      const id = this._pendingHint;
      this._pendingHint = null;
      this._hint(id);
    }
    if (ROUTE.id === 'touge') this._updateDownhill();
    if (run.rampage) this._updateRampage(dt);
    else {
      this._updateStops(dt);
      this._updateHurry();
    }

    if (run.t >= run.limit && !run.finished) this._finish(run.rampage ? 'rampage' : 'timeout');
  }

  // ---------------- 踏切 ----------------
  _updateCrossing() {
    const run = this.run;
    const bus = this.bus;
    const cr = this.railway.crossingAt(bus.x, bus.z);
    // 電車にはねられたあと、線路の上にいる間は同じ事故を二度数えない（線路から出るまで延長）
    if ((this._trainCd || 0) > run.t && bus.z > RAIL.z0 - 3 && bus.z < RAIL.z1 + 3) this._trainCd = run.t + 1.5;
    // 電車にはね飛ばされている間は踏切無視に数えない
    const knocked = bus.knockT > 0 || bus.airborne || (this._trainCd || 0) > run.t;
    // 一時停止：停止線の手前（バスの前の端から 15m 以内）で完全に止まったら記録
    const ap = this.railway.approach(bus.x, bus.z, bus.h);
    const front = ap ? ap.dist - BUS.length / 2 : Infinity;
    run.crApproach = ap && front < 45 && front > -3 ? ap : null;
    if (ap && front < 15 && front > -2.5 && bus.speed < 0.3 && !(run.crStopped && run.crStopped.key === ap.key)) {
      run.crStopped = { key: ap.key, t: run.t };
      if (!run.rampage && !ap.c.warn) this._floatWorld(bus.x, 4.2, bus.z, '右よし、左よし！', 'pita');
    }
    // 踏切に入った瞬間の遮断機の状態を覚えておく（渡っている途中で鳴り始めたら、そのまま渡りきってよい）
    if (cr !== run.crNow) {
      const entering = cr && !run.crNow;
      run.crNow = cr;
      run.crEnterGate = cr && cr.warn ? cr.gate : 0;
      if (entering) this._enterCrossing(cr, knocked);
    }
    if (cr && cr.warn && run.crEnterGate > 0.25 && bus.speed > 1 && !cr.violated && !knocked) {
      cr.violated = true;
      cr.broken = true;
      this.effects.chips_(cr.x, 1, bus.z, 10, ['#ffd400', '#111111']);
      this.audio.play('sign', { volume: 0.9 });
      if (run.rampage) {
        this._rampageHit(RAMPAGE.points.crossing, '遮断機', cr.x, bus.z, 'crossing');
      } else {
        const amt = RULES.crossingPenalty * run.mods.fineMult;
        run.ledger.chargeEvent('crossing', amt, '踏切無視', run.t);
        this._heat(POLICE.crossing);
        run.crossingFines++;
        this.hud.toast(`踏切無視！ 遮断機を突破 −¥${amt.toLocaleString()}`, 'bad');
        this._floatWorld(bus.x, 3, bus.z, `−¥${amt.toLocaleString()} 踏切無視`, 'fine big');
        this._voice('crossing', 1, true);
      }
    }
    // 線路の上にいるのに電車が迫ってきたら警笛
    if (cr && this.railway.nearestTrain(bus.x, bus.z) < 110 && (run.hornT || 0) < run.t) {
      run.hornT = run.t + 6;
      this.audio.play('train_horn', { volume: 0.9 });
    }
    // 踏切に近づいたらヒント（一時停止のルール）
    if ((run.crApproach && front < 50) || this.railway.nearestWarn(bus.x, bus.z) < 45) this._hint('crossStop');
  }

  /** 踏切に入った：停止線の手前で一時停止していたか */
  _enterCrossing(cr, knocked) {
    const run = this.run;
    const bus = this.bus;
    const fz = Math.cos(bus.h);
    const vf = bus.vx * Math.sin(bus.h) + bus.vz * fz;
    // 吹っ飛ばされた・横向き・後ろ向きに入ったときは数えない
    if (knocked || Math.abs(fz) < 0.6 || vf < 0.5) return;
    const dir = fz > 0 ? 1 : -1;
    const key = this.railway.keyFor(cr, dir);
    const plan = run.crossPlan.find((e) => !e.passed && e.c === cr && e.dir === dir);
    if (plan) plan.passed = true;
    const ok = run.crStopped && run.crStopped.key === key && run.t - run.crStopped.t < 40;
    run.crStopped = null;
    if (run.rampage) return;
    if (ok) this._crossOk(cr);
    else this._crossSkip(cr);
  }

  /** 一時停止してから渡った（見張りのパトカーの前なら模範運転） */
  _crossOk(cr) {
    const run = this.run;
    const bus = this.bus;
    run.crossOk++;
    const watcher = this._watcherAt(cr);
    const bonus = RULES.crossStopBonus + (watcher ? RULES.crossWatchBonus : 0);
    run.skill += bonus;
    this._floatWorld(bus.x, 3.6, bus.z, `${watcher ? '模範運転！' : '一時停止ヨシ！'} +¥${bonus.toLocaleString()}`, 'pita');
    if (watcher) this._floatWorld(watcher.x, 3, watcher.z, 'よろしい', 'pita');
    this.audio.play('coin', { volume: 0.6 });
  }

  /** 一時停止しないで踏切に入った：見張りのパトカーに見られたら追われる。見られていなくても手配度が上がる */
  _crossSkip(cr) {
    const run = this.run;
    const bus = this.bus;
    const P = this.police;
    run.crossSkips++;
    // 遮断機を突破したときは、そちらの罰金と知らせを出す
    const barrier = cr.warn && run.crEnterGate > 0.25;
    if (!run.policeOn) {
      if (!barrier) {
        this.hud.toast('踏切の手前では一時停止！ 停止線の手前で止まってから渡ろう', 'warn');
        this._floatWorld(bus.x, 3.4, bus.z, '一時停止して！', 'fine');
      }
      return;
    }
    const watcher = this._watcherAt(cr);
    const chasing = P.state === 'chase';
    this._heat(POLICE.noStop);
    if (watcher || chasing) run.tickets++;
    this._voice('crossing', 1, true);
    if (watcher) {
      // 見張りのパトカーが赤色灯をつけて追ってくる（少なくとも ★1）
      run.heat = Math.max(run.heat, 30);
      this._floatWorld(P.x, 3.4, P.z, 'そこのバス、止まりなさい！', 'fine big');
      P.start(P.x, P.z, P.h, 0);
      this._chaseBegin(Math.max(1, this._stars()), true);
      this._highlight('踏切の見張りに見つかる', 40, 2.5, 0.2, 'police');
      return;
    }
    // 見張りがいなくても、ときどき通報されてパトカーが出動する（後ろから追ってくる）
    if (!chasing && !barrier && run.policeRnd() < POLICE.reportChance && P.state !== 'fly' && run.policeCd < run.t) {
      const spot = spotBehind(bus, 70, 40);
      if (spot) {
        run.heat = Math.max(run.heat, 30);
        run.tickets++;
        P.start(spot.x, spot.z, spot.h, Math.min(14, bus.speed));
        this._chaseBegin(Math.max(1, this._stars()));
        this.hud.toast('踏切で一時停止しなかったのを通報された！', 'bad');
        return;
      }
    }
    if (barrier) return;
    if (chasing) this.hud.toast(`一時停止違反！（追跡中の違反 ${run.tickets} 件。捕まると 1 件 −¥${POLICE.stopFine.toLocaleString()}）`, 'bad');
    else this.hud.toast('踏切で一時停止しなかった！ 今回は見られていなかったが、手配度が上がった', 'warn');
    this._floatWorld(bus.x, 3.4, bus.z, '一時停止違反', 'fine big');
  }

  // ---------------- 天気 ----------------
  /** 雨の夜はときどき雷（空が光って、少しあとにゴロゴロ） */
  _updateThunder(dt) {
    const a = this.atmo;
    const run = this.run;
    const on = !!run && this.state === 'playing' && a.rainy;
    this.audio.updateRain(on ? 1 : 0);
    if (!on) {
      if (this._flash) {
        this._flash = 0;
        a.set(a.id, this.q.fogFar);
      }
      return;
    }
    if (a.dark > 0.5) {
      this._thunderT = (this._thunderT ?? 8 + Math.random() * 10) - dt;
      if (this._thunderT <= 0) {
        this._thunderT = 14 + Math.random() * 18;
        this._flash = 0.35;
        this.audio.play('thunder', { volume: 0.7, delay: 0.5 + Math.random() * 1.2 });
      }
    }
    if (this._flash > 0) {
      this._flash -= dt;
      const k = this._flash > 0.22 || (this._flash > 0.06 && this._flash < 0.12) ? 1 : 0;
      this.hemi.intensity = a.baseHemi + k * 2.2;
      if (this._flash <= 0) this.hemi.intensity = a.baseHemi;
    }
  }

  // ---------------- 跳ね橋 ----------------
  _updateBridge(dt) {
    const run = this.run;
    const bus = this.bus;
    const db = this.drawbridge;
    const cx = (BRIDGE.x0 + BRIDGE.x1) / 2, cz = (BRIDGE.z0 + BRIDGE.z1) / 2;
    const d = Math.hypot(bus.x - cx, bus.z - cz);
    if (d > 230) run.bridgeArmed = true;
    // 順路が跳ね橋を渡るとき、バスが近づくと鐘が鳴って橋が上がる（待つか、回り道か、飛ぶか）
    if (!run.rampage && run.bridgeArmed && db.phase === 'down' && d < 200 && d > 85 && this._route) {
      const hit = this._route.some((p) => p.x > BRIDGE.x0 && p.x < BRIDGE.x1 && p.z > BRIDGE.z0 - 6 && p.z < BRIDGE.z1 + 6);
      if (hit) {
        run.bridgeArmed = false;
        if (run.rnd() < (run.mods.bridge ?? 0.7)) {
          db.raise();
          run.bridgeWait = 0;
          run.bridgeWaitAcc = 0;
          run.bridgeWaitDone = false;
          this.hud.toast('跳ね橋が上がります！ 止まって待てば、待った時間は運行調整で取り戻せます', 'warn');
          this.hud.big('跳ね橋が上がる！', '止まって待つ？ 限界突破で飛ぶ？', 1.8, 'warn');
          this._hint('bridge');
        }
      }
    }
    // 運行調整：遮断機の前で待っている時間を実際に測って、ここから先の時刻表を後ろへずらす（飛べばそのぶん巻ける）
    if (!run.rampage && run.bridgeWait != null) {
      const waiting = db.closed && bus.speed < 2 && db.shouldStop(bus.x, bus.z, bus.h) < 80;
      if (waiting) {
        run.bridgeWait += dt;
        run.bridgeWaitAcc += dt;
        while (run.bridgeWaitAcc >= 1) {
          run.bridgeWaitAcc -= 1;
          this._shiftTimetable(1);
        }
      } else if (!db.closed && !run.bridgeWaitDone) {
        run.bridgeWaitDone = true;
        // 止まるまでの減速と、また走り出すまでの加速のぶんも足す
        if (run.bridgeWait > 1) {
          this._shiftTimetable(4);
          this.hud.toast(`運行調整 +${Math.round(run.bridgeWait) + 4}秒（跳ね橋を待ったぶん）`, 'good');
        }
        run.bridgeWait = null;
      }
    }
    // 遮断機を突破して上がりかけの橋へ（罰金はなし。手配度は上がる）
    const inGate = bus.x > BRIDGE.x0 - 1 && bus.x < BRIDGE.x1 + 1 && bus.z > BRIDGE.gateN && bus.z < BRIDGE.gateS;
    if (inGate && !run.inBridge && db.closed && !run.rampage) {
      this._heat(POLICE.crossing);
      this._floatWorld(bus.x, 3, bus.z, '遮断機突破！', 'fine big');
      this.audio.play('sign', { volume: 0.8 });
    }
    run.inBridge = inGate;
    // 川に落ちた
    if (bus.splash && !(run.splashT > 0)) this._onSplash();
    if (run.splashT > 0) {
      run.splashT -= dt;
      if (run.splashT <= 0) this._afterSplash();
    }
  }

  /** ここから先の停留所の時刻表と制限時間を sec 秒後ろへずらす（跳ね橋待ちの運行調整） */
  _shiftTimetable(sec) {
    const run = this.run;
    const k0 = run.course.indexOf(run.next);
    for (let k = Math.max(0, k0); k < run.course.length; k++) this.stops[run.course[k]].scheduled += sec;
    if (run.stops[run.next]) run.stops[run.next].legPlan = (run.stops[run.next].legPlan || 0) + sec;
    run.limit += sec;
    run.bridgeShift += sec;
  }

  _onSplash() {
    const run = this.run;
    const bus = this.bus;
    run.splashT = 1.3;
    run.splashFrom = bus.vz > 0 ? 'N' : 'S';
    run.jump = null;
    for (let k = 0; k < 4; k++) this.effects.splash(bus.x + (Math.random() - 0.5) * 4, bus.z + (k - 1.5) * 3);
    this.audio.play('splash', { volume: 1 });
    this.cam.shake = Math.max(this.cam.shake, 0.9);
    this._voice('splash', 1, true);
    this._unlock('dobon');
    this._highlight('跳ね橋から川へドボン', 80, 3.5, 0.4, 'splash');
    if (run.rampage) {
      this._rampageHit(4000, '川へダイブ', bus.x, bus.z, 'splash');
      return;
    }
    const amt = 3000 * run.mods.fineMult;
    run.ledger.chargeEvent('splash', amt, '川へ転落', run.t);
    this._rough('crash');
    this.hud.big('ドボン！', `川に落ちた −¥${amt.toLocaleString()}`, 1.6, 'bad');
  }

  /** 川から引き上げて、来た側の遮断機のすぐ手前に戻す。橋はすぐ下ろしはじめる（長く待たせない） */
  _afterSplash() {
    const run = this.run;
    const fromN = run.splashFrom === 'N';
    const x = fromN ? 308 : 300, z = fromN ? BRIDGE.gateN - 5 : BRIDGE.gateS + 5;
    this.bus.reset(x, z, fromN ? 0 : Math.PI);
    if (!run.rampage) {
      this.drawbridge.lowerNow();
      this.hud.toast('川から引き上げた！ 橋はすぐ下ります', 'info');
    }
    this.bus.load = run.onboard / RULES.capacity;
    this.audio.play('reset');
    this.effects.dust(x, z, 8, ['#ffffff', '#cfe9ff']);
    this._camSnap = true;
  }

  // ---------------- ジャンプ ----------------
  _updateJump() {
    const run = this.run;
    const bus = this.bus;
    if (bus.takeoff) {
      bus.takeoff = false;
      const db = this.drawbridge;
      const onBridge = bus.x > BRIDGE.x0 - 1 && bus.x < BRIDGE.x1 + 1 && bus.z > BRIDGE.z0 - 1 && bus.z < BRIDGE.z1 + 1 && db.angle > 0.08;
      // 大ジャンプ（跳ね橋・勢いのあるジャンプ台）は横からのカメラとスローで見せる
      const big = onBridge || bus.airVy > 8.5;
      run.jump = { t0: run.t, x0: bus.x, z0: bus.z, peak: bus.alt, bridge: onBridge, angle: db.angle, fromN: bus.vz > 0, big, dir: Math.atan2(bus.vx, bus.vz), side: big ? this._jumpSide(bus) : 0 };
      this.audio.play('jump', { volume: 0.8 });
    }
    const j = run.jump;
    if (!j) return;
    j.peak = Math.max(j.peak, bus.alt);
    if (j.big && !j.slowed && bus.airborne && bus.airVy < 3) {
      j.slowed = true;
      this.airSlow = 0.9;
    }
    if (bus.airborne) return;
    this.airSlow = 0;
    // 着地
    run.jump = null;
    const air = run.t - j.t0;
    const dist = Math.hypot(bus.x - j.x0, bus.z - j.z0);
    if (air < 0.35) return;
    run.jumps++;
    run.bestJump = Math.max(run.bestJump, dist);
    this.cam.shake = Math.max(this.cam.shake, Math.min(0.9, (bus.landing || 0) * 0.05));
    this.cam.punch = Math.max(this.cam.punch || 0, 0.5);
    this.effects.dust(bus.x, bus.z, 10, ['#d9d2c3', '#c2b8a6']);
    this.audio.play('wall', { volume: Math.min(1, 0.3 + (bus.landing || 0) * 0.04) });
    if (j.bridge) {
      // 跳ね橋を飛び越えた（向こう側に着地）
      const across = j.fromN ? bus.z > BRIDGE.z0 + BRIDGE.leaf * 0.9 : bus.z < BRIDGE.z1 - BRIDGE.leaf * 0.9;
      if (across) {
        run.bridgeJumps++;
        // 橋が高く上がっているほど難しい（上がりきりは限界突破が要る）ので、ご褒美も大きい
        const lift = Math.min(1, j.angle / BRIDGE.maxAngle);
        const amt = run.rampage ? 0 : Math.round((2000 + 4000 * lift) / 500) * 500 * (run.mods.jumpMult || 1);
        if (run.rampage) this._rampageHit(8000, '跳ね橋ジャンプ', bus.x, bus.z, 'bridge');
        else {
          run.skill += amt;
          this.hud.big('跳ね橋ジャンプ！', `${dist.toFixed(0)}m 飛んだ +¥${amt.toLocaleString()}`, 1.8, 'go');
        }
        this.audio.play('combo', { volume: 0.9 });
        this._unlock('bridge');
        this._highlight('跳ね橋ジャンプ', 95, 3.5, 0.2, 'bridge');
        // パトカーは跳ね橋を飛べない：追われていれば、その場で振り切り
        if (this.police.state === 'chase') this._escaped(Math.max(1, run.stars), 'bridge');
        return;
      }
    }
    if (dist >= 12) {
      const amt = run.rampage ? 0 : Math.min(3000, Math.round((dist * 40) / 100) * 100) * (run.mods.jumpMult || 1);
      if (run.rampage) this._rampageHit(Math.round(dist * 80), 'ジャンプ', bus.x, bus.z, 'jump');
      else if (amt > 0) {
        run.skill += amt;
        this._floatWorld(bus.x, 4, bus.z, `ジャンプ ${dist.toFixed(0)}m +¥${amt.toLocaleString()}`, 'fare big');
      }
      if (dist >= 30) this._unlock('jump');
      if (dist >= 22) this._highlight('大ジャンプ', 70, 3, 0.2, 'jump');
    }
  }

  /** 大ジャンプを横から写すカメラの置き場所（右か左。建物にめり込むなら 0 = 横からは写さない） */
  _jumpSide(bus) {
    const fx = Math.sin(bus.h), fz = Math.cos(bus.h);
    const ahead = Math.min(28, bus.speed * 0.9);
    for (const side of [1, -1]) {
      let ok = true;
      for (let a = 0; a <= ahead && ok; a += 4) {
        for (let d = 4; d <= 16 && ok; d += 3) {
          const px = bus.x + fx * a - fz * side * d, pz = bus.z + fz * a + fx * side * d;
          const rect = solidRectForTile(Math.floor(px / TILE), Math.floor(pz / TILE));
          if (rect && px > rect.x0 - 1 && px < rect.x1 + 1 && pz > rect.z0 - 1 && pz < rect.z1 + 1) ok = false;
        }
      }
      if (ok) return side;
    }
    return 0;
  }

  /** 電車にはねられた：バスが横転しながら吹っ飛ぶ */
  _onTrainHit(b) {
    const run = this.run;
    if (this._trainCd > run.t) return;
    this._trainCd = run.t + 3;
    const bus = this.bus;
    const train = b && b.train;
    const dir = train ? train.dir : 1;
    const away = train ? Math.sign(bus.z - train.z) || 1 : 1;
    const side = Math.random() < 0.5 ? -1 : 1;
    // 踏切の道路に沿って、線路の外へ放り出す（電車の進む向きにも少し流す）
    bus.vx *= 0.2;
    bus.vz *= 0.2;
    bus.knock(dir * 4, away * 17, 9, side * 3.5, side * (7 + Math.random() * 3));
    this.cam.shake = Math.max(this.cam.shake, 1.4);
    this.slowmo = 0.9;
    this.audio.play('train_crash', { volume: 1 });
    this.audio.play('glass', { volume: 0.7, delay: 0.05 });
    this.audio.play('train_horn', { volume: 0.8, delay: 0.1 });
    this.effects.carCrash(bus.x, bus.z, dir * 9, away * 4);
    this.effects.sparks_(bus.x, 1.6, bus.z, 60, { vx: dir * 12, speed: 14 });
    this.effects.chips_(bus.x, 2, bus.z, 26, ['#f7f5ee', '#1f8a4c', '#22313c', '#c9e3f5', '#ffcc33'], { vx: dir * 10, vz: away * 4, speed: 9, up: 10, size: [0.12, 0.35] });
    run.smokeT = 6; // しばらく煙を上げる
    this._highlight('電車にはね飛ばされる', 100, 4.5, 0.5);
    this._unlock('train');
    if (run.rampage) {
      this._rampageHit(RAMPAGE.points.train, '電車と衝突', bus.x, bus.z, 'train');
      this.hud.big('大惨事！', '電車にはね飛ばされた', 1.6, 'bad');
      return;
    }
    const amt = RULES.trainCrashPenalty;
    // 直前に同じ踏切で取った「踏切無視」は、この事故の罰金にまとめる（二重に取らない）
    const items = run.ledger.items;
    for (let k = items.length - 1; k >= 0; k--) {
      if (items[k].kind === 'crossing' && run.t - items[k].t < 8) {
        items.splice(k, 1);
        run.crossingFines = Math.max(0, run.crossingFines - 1);
        break;
      }
    }
    run.ledger.chargeEvent('train', amt, '電車と接触事故', run.t);
    this.hud.big('大惨事！', `電車と接触事故 −¥${amt.toLocaleString()}`, 2, 'bad');
    this._floatWorld(bus.x, 4, bus.z, `−¥${amt.toLocaleString()} 電車と接触`, 'fine big');
    if (run.onboard > 0) {
      run.ledger.chargeEvent('impact', RULES.impactPenalty, '乗客転倒', run.t);
      this.audio.play('fall', { volume: 0.8, delay: 0.6 });
    }
    setTimeout(() => this.run === run && this._voice('car', 1, true), 700);
  }

  // ---------------- ライバル ----------------
  _spawnRival(fromStop) {
    const run = this.run;
    const targetIdx = run.next + 1;
    const target = this.stops[targetIdx];
    if (!target || target.terminal || run.stops[targetIdx].status !== 'pending') return;
    const spot = spotBehind(this.bus, 46);
    if (!spot) return;
    this.rival.start(spot.x, spot.z, spot.h, target, Math.min(12, this.bus.speed + 3));
    this.rival.targetIdx = targetIdx;
    // 乗せ終わったら、その先の停留所のほうへ走り去る
    this.rival.next = this.stops[targetIdx + 1] || null;
    run.rivalTarget = targetIdx;
    this.audio.play('rival', { volume: 0.8 });
    this.hud.big('ライバル出現！', `ギリギリ交通が「${target.name}」の客を狙っている`, 2.2, 'bad');
    this.hud.toast(`先に「${target.name}」に着かないと客を半分取られる！`, 'warn');
    this._hint('rival');
    void fromStop;
  }

  _onRivalArrive() {
    const run = this.run;
    const i = this.rival.targetIdx;
    const st = run.stops[i];
    if (!st || st.status !== 'pending') return;
    const s = this.stops[i];
    const n = st.shown;
    const take = Math.min(n, Math.ceil(n / 2));
    if (take <= 0) return;
    st.stolen += take;
    st.shown -= take;
    run.rivalLosses++;
    run.rivalTarget = -1;
    this.passengers.board(s, this.rival.doorPos(), take, () => {});
    this.audio.play('late', { volume: 0.7 });
    this.hud.toast(`ライバルに「${s.name}」の客を ${take} 人横取りされた！`, 'bad');
  }

  _onRivalBump(hit) {
    const run = this.run;
    const r = this.rival.bus;
    // ライバルとの接触は「乗客転倒」や VIP の機嫌には数えない（この物理ステップの衝撃を無視する）
    this._rivalBumped = true;
    r.x -= hit.nx * hit.depth * 0.45;
    r.z -= hit.nz * hit.depth * 0.45;
    r.vx -= hit.nx * 2;
    r.vz -= hit.nz * 2;
    if ((this._rivalBumpCd || 0) > run.t) return;
    this._rivalBumpCd = run.t + 1.5;
    this.audio.play('wall', { volume: 0.7 });
    this.effects.sparks_((this.bus.x + r.x) / 2, 1.2, (this.bus.z + r.z) / 2, 12);
    this._voice('car', 0.6);
  }

  // ---------------- 急ぎの客 ----------------
  _updateHurry() {
    const run = this.run;
    for (const h of run.hurry) {
      if (h.state === 'riding' && run.t > h.deadline) {
        h.state = 'failed';
        this.hud.toast(`急ぎの客が間に合わず怒っている…（${this.stops[h.to].name}）`, 'bad');
        this._voice('late', 1, true);
      }
    }
  }

  // ---------------- 暴走モード ----------------
  _rampageHit(points, label, x, z, kind = '') {
    const rp = this.run.rampage;
    const t = this.run.t;
    // 違う種類のものを続けて壊すとコンボが伸びる（同じ種類ばかりだと伸びない）
    const before = rp.chain;
    if (t - rp.lastHitT > RAMPAGE.comboWindow) rp.chain = 1;
    else if (kind !== rp.lastKind) rp.chain++;
    rp.lastKind = kind;
    rp.lastHitT = t;
    rp.maxChain = Math.max(rp.maxChain, rp.chain);
    rp.destroyed++;
    // パトカーに追われている間は破壊点 2 倍
    const chased = this.police.state === 'chase' ? 2 : 1;
    const mult = rampageMultiplier(rp.chain) * chased;
    const got = Math.round(points * mult);
    rp.points += got;
    this._floatWorld(x, 2, z, `+${got.toLocaleString()}${mult > 1 ? ` ×${mult}` : ''} ${label}`, 'fare');
    if (rp.chain !== before && (rp.chain === 7 || rp.chain === 12)) this._highlight(`${rp.chain} コンボ破壊`, 40 + rp.chain * 2, undefined, 0.15, 'combo');
    if (rp.chain !== before && (rp.chain === 3 || rp.chain === 7 || rp.chain === 12)) {
      this.hud.big(`${rp.chain} コンボ！`, `破壊点 ×${mult}`, 0.9, 'go');
      this.audio.play('combo', { volume: 0.7 });
    }
  }

  _updateRampage() {
    const rp = this.run.rampage;
    if (rp.chain > 0 && this.run.t - rp.lastHitT > RAMPAGE.comboWindow) rp.chain = 0;
  }

  _updateStops(dt) {
    const run = this.run;
    const bus = this.bus;
    // ほぼ止まった状態が少し続いたら「停車」（ピタ止めは止まった位置で判定）
    run.stillT = bus.speed * 3.6 <= RULES.stopSpeedKmh ? run.stillT + dt : 0;
    const slow = run.stillT >= 0.15;
    const lastIdx = this.stops.length - 1;

    // 待機客の減少（未到着の停留所）
    for (let i = 0; i < this.stops.length; i++) {
      const st = run.stops[i];
      if (st.status !== 'pending') continue;
      const s = this.stops[i];
      const n = Math.max(0, remainingPassengers(st.base, run.t - s.scheduled) - st.stolen);
      if (n < st.shown) {
        this.passengers.setWaiting(s, n);
        if (i === run.next) {
          this.hud.toast(`${s.name}の客が待ちきれずに帰った… 残り${n}人`, 'warn');
          this.audio.play('leave', { volume: 0.6 });
          this._hint('late');
        }
        st.shown = n;
      }
    }

    // 乗降処理中
    if (run.serving >= 0) {
      const i = run.serving;
      const st = run.stops[i];
      const s = this.stops[i];
      st.elapsed += dt;
      const all = st.boarded >= st.result.board;
      this.hud.dwell(Math.min(st.elapsed / st.dwell, all ? 1 : 0.95), s.terminal ? 'お降りのお客様…' : `乗降中… ${st.boarded}/${st.result.board}人`);
      if ((st.elapsed >= st.dwell && all) || st.elapsed > st.dwell + 4) {
        // 取りこぼし分を精算
        while (st.boarded < st.result.board) this._boardOne(i);
        st.status = 'done';
        run.serving = -1;
        run.depT = run.t;
        bus.doorTarget = 0;
        this.hud.dwell(null);
        this.audio.play('door', { volume: 0.7 });
        if (s.terminal) {
          this._finish('clear');
          return;
        }
        run.next = this._nextInCourse(i);
        const ns = this.stops[run.next];
        this._setMarker(ns);
        this.audio.say(`発車します。次は、${ns.kana}です。`);
        this.hud.toast(`次は ${ns.name}`, 'info');
        // ライバル出現（この停留所を出たところで後ろから）
        if (run.rivalAt.includes(i) && this.rival.state === 'off') setTimeout(() => this.run === run && this.state === 'playing' && this._spawnRival(i), 1500);
      }
      return;
    }

    if (!slow) {
      run.terminalHold = 0;
      if (run.missHold) {
        run.missHold = false;
        this.hud.dwell(null);
      }
      return;
    }
    // 到着判定: 次の停留所、または終点（途中打ち切り）
    const candidates = [run.next];
    if (run.next !== lastIdx) candidates.push(lastIdx);
    for (const idx of candidates) {
      const s = this.stops[idx];
      if (!inZone(s, bus.x, bus.z)) continue;
      if (idx === lastIdx && run.next !== lastIdx) {
        // 終点に早く入った: 3秒停車し続けたら残りを通過扱いで終了
        run.terminalHold += dt;
        this.hud.dwell(run.terminalHold / 3, '残りの停留所を通過して運行終了…');
        if (run.terminalHold < 3) return;
        for (let k = run.next; k < lastIdx; k++) if (run.stops[k].status === 'pending') run.stops[k].status = 'skipped';
      } else if (!s.terminal) {
        // 停止位置が大きくずれていたら、すぐには到着にしない（少し動いて止め直せる）
        const err = stopError(s, bus.x, bus.z);
        const g = pitaGrade(err.along, err.gap).grade;
        const hold = g === 'miss' ? RULES.missHoldSec : g === 'good' ? RULES.goodHoldSec : 0;
        if (run.stillT < hold) {
          run.missHold = true;
          const a = this._pitaAhead(s, err);
          const where = Math.abs(a) >= 0.6 ? `${Math.abs(a).toFixed(1)}m ${a > 0 ? '行き過ぎ' : '手前'}` : '縁石から遠い';
          this.hud.dwell(run.stillT / hold, `位置ずれ（${where}）… 動けば止め直せます`);
          return;
        }
      }
      run.missHold = false;
      this._arrive(idx);
      return;
    }
    if (run.terminalHold > 0) {
      run.terminalHold = 0;
      this.hud.dwell(null);
    }
  }

  _arrive(i) {
    const run = this.run;
    const s = this.stops[i];
    const st = run.stops[i];
    const bus = this.bus;
    const res = resolveStop({
      initialWaiting: st.base,
      alighting: s.terminal ? run.onboard : s.off + run.specials.filter((sp) => sp.type === 'school' && sp.state === 'riding' && sp.to === i).length * SPECIAL.schoolCount,
      scheduledSec: s.scheduled,
      arrivalSec: run.t,
      onboard: run.onboard,
      taken: st.stolen,
    });
    st.result = res;
    st.arrival = run.t;
    // ゴースト対戦：相手との差。勝敗は最終スコアなので、道中もスコアの差を主に見せる（タイム差は添えるだけ）
    st.scoreAt = this._scoreNow();
    if (run.vs && run.vs.a && run.vs.a[i] != null) {
      const diff = run.t - run.vs.a[i];
      run.vsLast = diff;
      const timeText = diff <= 0 ? `${Math.abs(diff).toFixed(1)}秒リード` : `${diff.toFixed(1)}秒遅れ`;
      const ps = run.vs.p && run.vs.p[i];
      let text, good;
      if (ps != null) {
        const sd = st.scoreAt - ps;
        good = sd >= 0;
        const who = run.vs.n || '挑戦者';
        text = sd === 0 ? `VS ${who}：スコア互角！（${timeText}）` : `VS ${who}：スコア ${sd > 0 ? '+' : '−'}¥${Math.abs(sd).toLocaleString()} ${sd > 0 ? 'リード！' : '負けている…'}（${timeText}）`;
      } else {
        good = diff <= 0;
        text = `VS ${run.vs.n || '挑戦者'}：${timeText}${good ? '！' : '…'}（勝敗は最終スコア）`;
      }
      setTimeout(() => this.run === run && this.hud.toast(text, good ? 'good' : 'warn'), 900);
    }
    st.status = 'serving';
    st.boarded = 0;
    st.elapsed = 0;
    st.dwell = dwellTime(res.board, res.off);
    run.serving = i;
    run.next = i;
    run.onboard -= res.off;
    bus.vx = 0;
    bus.vz = 0;
    bus.doorTarget = 1;
    bus.load = run.onboard / RULES.capacity;
    // 定時コンボ
    let bonus = 0;
    const prevCombo = run.combo;
    if (res.onTime) {
      run.combo++;
      run.maxCombo = Math.max(run.maxCombo, run.combo);
      bonus = comboBonus(run.combo, run.mods.comboMult);
      run.bonus += bonus;
      if (run.combo >= 10) this._unlock('combo10');
    } else run.combo = 0;
    res.bonus = bonus;
    // 巻きボーナス：この区間を想定より速く走った（停留所を飛ばして終点に来たときはなし）
    const saved = (st.legPlan || 0) - (run.t - run.depT);
    const maki = run.stops.some((x) => x.status === 'skipped') ? 0 : makiBonus(saved, (run.mods.makiMult || 1) * (this.police.state === 'chase' ? 2 : 1));
    st.saved = saved;
    if (maki > 0) {
      run.maki += maki;
      run.makiLegs++;
      setTimeout(() => this.run === run && this._floatWorld(bus.x, 6, bus.z, `${saved.toFixed(1)}秒巻き +¥${maki.toLocaleString()}`, 'fare'), 450);
    }
    // ピタ止め（中扉を標柱の横に、縁石ぎりぎりに）
    const err = stopError(s, bus.x, bus.z);
    const pg = pitaGrade(err.along, err.gap, run.mods.pitaMult);
    run.pita[pg.grade]++;
    run.skill += pg.bonus;
    st.pita = pg.grade;
    const advice = this._pitaAdvice(s, err, pg.grade);
    // 見出し（定時・遅延）を先に出す。あとから出る浮き文字はこの見出しにかぶらない位置に出る
    const pitaText = pg.grade === 'miss' ? (advice ? `　停止位置 ${advice}` : '') : `　${pg.label}`;
    if (s.terminal) {
      this.hud.big('終点 限界駅', (res.onTime ? `定時到着！ +¥${bonus}` : `遅延 ${Math.round(res.delay)}秒`) + pitaText, 2, res.onTime ? 'good' : 'bad');
    } else if (res.onTime) {
      this.hud.big(run.combo >= 2 ? `定時コンボ ×${run.combo}` : '定時到着！', `+¥${bonus.toLocaleString()} ボーナス${pitaText}`, 1.4, 'good');
    } else {
      this.hud.big(`遅延 ${Math.round(res.delay)}秒`, res.lost > 0 ? `${res.lost}人が待ちきれず帰宅…` : 'お客様はまだ待っていた', 1.6, 'bad');
    }
    if (run.pita.perfect >= 6) this._unlock('pitamaster');
    if (i <= 1 && !s.terminal) setTimeout(() => this.run === run && this._hint('pita'), 1800);
    this.bus.setOnboard(run.onboard, RULES.capacity);
    this.audio.play('door', { volume: 0.7 });
    if (res.onTime) {
      this.audio.play('ontime', { volume: 0.8 });
      this._voice(pg.grade === 'perfect' ? 'pita' : 'ontime', 0.8, true);
      if (res.delay > -1) this._unlock('justintime');
    } else {
      this.audio.play('late', { volume: 0.7 });
      if (res.lost > 0) this._voice('late', 0.9, true);
    }
    if (pg.grade !== 'miss') {
      this.audio.play(pg.grade === 'perfect' ? 'pita' : 'coin', { volume: pg.grade === 'perfect' ? 0.8 : 0.5, delay: 0.25 });
      this._floatWorld(bus.x, 4.5, bus.z, `${pg.label} +¥${pg.bonus}${advice ? `（${advice}）` : ''}`, pg.grade === 'perfect' ? 'pita' : 'fare');
      if (pg.grade === 'perfect') {
        this.effects.confetti(bus.x, 6, bus.z, 18);
        this._highlight(run.combo >= 3 ? `ピタッ！＋定時コンボ ×${run.combo}` : 'ピタッ！', 20 + Math.min(20, run.combo * 2), undefined, 0.15, 'pita');
      }
    } else if (!s.terminal) this._floatWorld(bus.x, 4.5, bus.z, `停止位置ずれ（${advice}）`, 'miss');
    if (!res.onTime && prevCombo >= 2) this.hud.toast(`定時コンボが途切れた…（${prevCombo}連続）`, 'warn');
    // ライバルとの競争
    if (run.rivalTarget === i && this.rival.state === 'race') {
      run.rivalWins++;
      run.rivalTarget = -1;
      run.skill += RULES.rivalWin;
      this.rival.giveUp();
      this.hud.toast(`ライバルに競り勝った！ +¥${RULES.rivalWin.toLocaleString()}`, 'achieve');
      this.audio.play('combo', { volume: 0.7, delay: 0.5 });
      this._unlock('rival');
      this._highlight('ライバルに競り勝つ', 45, 2.5);
    }
    // 急ぎの客
    for (const h of run.hurry) {
      if (h.to === i && h.state === 'riding') {
        h.state = 'done';
        const tip = RULES.hurryTip * run.mods.tipMult;
        run.tips += tip;
        run.hurryDone++;
        this.hud.toast(`急ぎの客を送り届けた！ チップ ¥${tip.toLocaleString()}`, 'achieve');
        this._floatWorld(bus.x, 5.2, bus.z, `チップ +¥${tip.toLocaleString()}`, 'pita');
        this.audio.play('tip', { volume: 0.8, delay: 0.4 });
        setTimeout(() => this.run === run && this._voice('thanks', 1, true), 900);
        if (run.hurryDone >= 3) this._unlock('tipking');
      }
      if (h.from === i && h.state === 'waiting') {
        h.state = 'riding';
        const allot = (this.stops[h.to].scheduled - s.scheduled) * 0.95 + 8;
        h.deadline = run.t + allot;
        h.allot = allot;
        setTimeout(() => {
          if (this.run !== run) return;
          this.hud.big('急ぎの客が乗車！', `${this.stops[h.to].name}まで ${Math.round(allot)}秒以内に！`, 2, 'go');
          this._voice('hurry', 1, true);
          this._hint('hurry');
        }, 1600);
        this._updateHurryMarkers();
      }
    }

    // 個性のある乗客
    for (const sp of run.specials) {
      if (sp.to === i && sp.state === 'riding') this._deliverSpecial(sp, res);
    }
    for (const sp of run.specials) {
      if (sp.from === i && sp.state === 'waiting') {
        sp.state = 'riding';
        const to = this.stops[sp.to].name;
        setTimeout(() => {
          if (this.run !== run) return;
          if (sp.type === 'vip') this.hud.big('VIP が乗車！', `${to}まで丁寧に。機嫌がいいほどチップ`, 2.2, 'go');
          else if (sp.type === 'thrill') this.hud.big('スリル好きが乗車！', `${to}まで暴れて運ぶとスリル代`, 2.2, 'go');
          else this.hud.big(`修学旅行の団体 ${SPECIAL.schoolCount}人！`, `${to}まで定時に運べばボーナス`, 2.2, 'go');
        }, 1700);
      }
    }
    this._updateSpecialMarkers();

    // 乗客の動き
    const fx = Math.sin(bus.h), fz = Math.cos(bus.h);
    const lx = fz, lz = -fx; // 左（ドア側）
    const mid = { x: bus.x + lx * 1.6, z: bus.z + lz * 1.6 };
    const front = { x: bus.x + fx * 4 + lx * 1.6, z: bus.z + fz * 4 + lz * 1.6 };
    this.passengers.alight(s, front, Math.min(14, res.off));
    this.passengers.setWaiting(s, res.waiting);
    const n = this.passengers.board(s, mid, res.board, () => this._boardOne(i));
    st.visualBoard = n;
    if (n < res.board) {
      // 見た目の人数が足りない分は時間差で精算
      for (let k = n; k < res.board; k++) setTimeout(() => this.run === run && st.status === 'serving' && this._boardOne(i), 300 + k * 150);
    }

    if (run.infoQueue && run.infoQueue.length) {
      const q = run.infoQueue;
      run.infoQueue = null;
      q.forEach((t, k) => setTimeout(() => this.run === run && this.hud.toast(t, 'info'), 1600 + k * 900));
    }
    if (res.leftBehind > 0) this.hud.toast(`満員で${res.leftBehind}人乗れず…`, 'warn');
  }

  /** ピタ止めで、どれだけずれていたか（「2.4m 手前」など） */
  _pitaAdvice(s, err, grade) {
    if (grade === 'perfect') return '';
    const ahead = this._pitaAhead(s, err);
    const parts = [];
    if (Math.abs(ahead) > 0.6) parts.push(`${Math.abs(ahead).toFixed(1)}m ${ahead > 0 ? '行き過ぎ' : '手前'}`);
    if (err.gap > 0.9) parts.push(`縁石まで ${err.gap.toFixed(1)}m`);
    return parts.join('・');
  }

  /** 停留所を少し（40m 以内）行き過ぎて、同じ車線を同じ向きに走っているなら、行き過ぎた距離。そうでなければ null */
  _overshoot(s, st) {
    if (!st || st.status !== 'pending' || s.terminal || !s.target || !s.travel || this.run.serving >= 0) return null;
    const bus = this.bus;
    const err = stopError(s, bus.x, bus.z);
    const ahead = this._pitaAhead(s, err);
    if (ahead < 1.5 || ahead > 40 || err.gap > 4.5) return null;
    const ht = Math.atan2(s.travel.x, s.travel.z);
    if (Math.cos(bus.h - ht) < 0.7) return null;
    return ahead;
  }

  /** バックの操作の書き方（タッチ操作ならボタン名） */
  _backKey() {
    return this.ui.touchOn && this.ui.touchOn() ? 'ブレーキ長押し' : '↓（S）長押し';
  }

  /** 目標までの残り（進行方向基準。負 = 手前、正 = 行き過ぎ） */
  _pitaAhead(s, err) {
    const sign = s.travel ? s.travel.x * s.along.x + s.travel.z * s.along.z : 1;
    return err.along * sign;
  }

  /** いまのスコア（見込み）：収入＋ボーナス＋運転技術・チップ・巻き − 罰金 */
  _scoreNow() {
    const run = this.run;
    return Math.round(run.fare + run.bonus + run.skill + run.tips + run.maki - run.ledger.total());
  }

  _boardOne(i) {
    const run = this.run;
    const st = run.stops[i];
    if (!st || st.boarded >= st.result.board) return;
    st.boarded++;
    run.onboard++;
    const x2 = this.police.state === 'chase' ? 2 : 1; // パトカーに追われている間は稼ぎ 2 倍
    run.fare += RULES.farePerPassenger * x2;
    this.bus.load = run.onboard / RULES.capacity;
    this.bus.setOnboard(run.onboard, RULES.capacity);
    if (run.onboard >= 45) this._unlock('full');
    this.audio.play('coin', { volume: 0.45, rate: 0.97 + Math.random() * 0.08, max: 3 });
    this._floatWorld(this.bus.x, 3.6, this.bus.z, x2 > 1 ? `+¥${RULES.farePerPassenger * x2} ×2` : `+¥${RULES.farePerPassenger}`, 'fare');
  }

  // ---------------- 限界突破ブースト ----------------
  _updateBoost(dt, input) {
    const run = this.run;
    const bus = this.bus;
    // 押した瞬間に発動（押し続けなくてよい）。ゲージを全部使い切るまで続き、その間はアクセル全開
    const pressed = !!input.boost && !run.boostPrev;
    run.boostPrev = !!input.boost;
    if (pressed && !run.boosting && run.serving < 0 && run.boost >= BOOST.minStart) {
      run.boosting = true;
      this.audio.play('boost', { volume: 0.9 });
      this.cam.shake = Math.max(this.cam.shake, 0.35);
      this.cam.punch = 1;
      if (run.onboard > 0) this._voice('boost', 1, true);
    }
    if (run.boosting) {
      // ブレーキを踏むか、乗降が始まったら解除（残りのゲージは取っておける）
      if (input.brake || run.serving >= 0) run.boosting = false;
      else {
        run.boost = Math.max(0, run.boost - BOOST.drain * dt);
        run.boostT += dt;
        this._rough('boost', dt);
        input.throttle = true;
        if (bus.speed * 3.6 >= 110) {
          this._unlock('limit');
          if (!run.boostClip) {
            run.boostClip = true;
            this._highlight('限界突破 時速110km超え', 50, 3, 0.15, 'boost');
          }
        }
        if (run.boost <= 0) run.boosting = false;
      }
    }
    bus.boosting = run.boosting;
  }

  /** 限界突破ゲージを溜める（暴走モードは多めに） */
  _addBoost(amount) {
    const run = this.run;
    if (!run || run.boosting) return;
    const before = run.boost;
    run.boost = Math.min(1, run.boost + amount * (run.rampage ? 1.6 : 1));
    if (before < 1 && run.boost >= 1) {
      this.audio.play('boost_ready', { volume: 0.7 });
      this.hud.toast(this.ui.touchOn && this.ui.touchOn() ? '限界突破ゲージ満タン！ 🔥ボタンをタップで発動' : '限界突破ゲージ満タン！ Shift で発動', 'achieve');
    }
    if (run.boost >= 0.5) this._hint('boost');
  }

  /** 峠線の下り区間にいるか（ドリフト代 2 倍） */
  _inDownhill() {
    const run = this.run;
    if (!run || run.rampage || run.serving >= 0) return false;
    const s = this.stops[run.next];
    return !!(s && s.downhill && this.bus.x > 440);
  }

  /** 峠の下りドリフト区間に入った・抜けたときの案内 */
  _updateDownhill() {
    const run = this.run;
    const on = this._inDownhill();
    if (on && !run.downhillOn) {
      run.downhillOn = true;
      run.downhillSeen = (run.downhillSeen || 0) + 1;
      if (run.downhillSeen === 1) this.hud.big('下りのドリフト区間！', 'ここから温泉街・ふもとまで ドリフト代 2 倍', 2.2, 'go');
    } else if (!on && run.downhillOn && run.serving < 0 && !(this.stops[run.next] && this.stops[run.next].downhill)) {
      run.downhillOn = false;
      if (run.tougeDrift > 0) this.hud.toast(`下りドリフト区間 おわり：峠ドリフト 合計 +¥${run.tougeDrift.toLocaleString()}`, 'good');
    }
  }

  /** ドリフトが終わった：長さに応じてドリフト代 */
  _endDrift() {
    const run = this.run;
    const bus = this.bus;
    const sec = run.driftCur;
    run.driftCur = 0;
    run.driftGap = 0;
    if (sec < DRIFT.minSec) return;
    run.driftCount++;
    if (run.rampage) {
      const pts = Math.round(sec * 600 / 10) * 10;
      run.rampage.points += pts;
      this._floatWorld(bus.x, 4, bus.z, `ドリフト ${sec.toFixed(1)}秒 +${pts.toLocaleString()}`, 'fare');
    } else {
      // 峠の下りドリフト区間・パトカーに追われている間は 2 倍（重なれば 4 倍）
      const down = this._inDownhill();
      const bonus = Math.min(DRIFT.max, Math.round((sec * DRIFT.perSec) / 10) * 10) * (this.police.state === 'chase' ? 2 : 1) * (down ? 2 : 1);
      run.driftBonus += bonus;
      run.skill += bonus;
      if (down) run.tougeDrift += bonus;
      this._floatWorld(bus.x, 4, bus.z, `${down ? '峠ドリフト' : 'ドリフト'} ${sec.toFixed(1)}秒 +¥${bonus.toLocaleString()}`, 'pita');
    }
    if (sec >= 1.5) this.audio.play('combo', { volume: 0.5 });
    if (sec >= 3) this._unlock('drift');
    if (sec >= 2.2) this._highlight(`バスでドリフト ${sec.toFixed(1)}秒`, 30 + Math.min(25, sec * 5), 2, 0.15, 'drift');
  }

  /** 走行中の演出: タイヤ痕・土煙・排気・乗客のひとこと・実績・音楽の盛り上がり */
  _updateDrivingFx(dt, input, skidding) {
    const run = this.run;
    const bus = this.bus;
    this.effects.skid.add(bus.rearWheels(), bus.h, skidding && !bus.airborne);
    run.dustT -= dt;
    if (bus._onCurb() && bus.speed > 4 && run.dustT <= 0) {
      run.dustT = 0.12;
      const w = bus.rearWheels()[Math.random() < 0.5 ? 0 : 1];
      this.effects.dust(w.x, w.z, 1);
    }
    if (skidding && bus.speed > 6 && run.dustT <= 0) {
      run.dustT = 0.1;
      const w = bus.rearWheels()[Math.random() < 0.5 ? 0 : 1];
      this.effects.dust(w.x, w.z, 1, ['#d8d8d8', '#c4c4c4', '#e8e8e8']);
    }
    // ドリフト：白煙・乗客の悲鳴・ゲージ。終わったらドリフト代
    if (bus.drifting && bus.speed > 6) {
      run.driftCur += dt;
      run.driftGap = 0;
      this._addBoost(BOOST.drift * dt);
      this._rough('drift', dt);
      run.smokeDT -= dt;
      if (run.smokeDT <= 0) {
        run.smokeDT = 0.035;
        for (const w of bus.rearWheels()) this.effects.puffs_(w.x, w.y + 0.3, w.z, 1, ['#f4f4f4', '#dedede', '#ffffff'], { spread: 0.3, rise: 0.9, size: [0.45, 0.8], grow: 2.6, life: [0.7, 1.2], drag: 1.5 });
      }
      if (run.onboard > 0 && run.driftCur > 0.7) this._voice('drift', 0.6);
    } else if (run.driftCur > 0) {
      run.driftGap += dt;
      if (run.driftGap > 0.3) this._endDrift();
    }
    // 限界突破：マフラーから炎
    if (run.boosting) {
      const e = bus.exhaustPos();
      const fx = Math.sin(bus.h), fz = Math.cos(bus.h);
      this.effects.puffs_(e.x, e.y + 0.1, e.z, 2, ['#fff3a0', '#ffd400', '#ff9a2e', '#ff4d00'], { spread: 0.12, rise: 0.25, size: [0.3, 0.55], grow: 1.1, life: [0.14, 0.28], vx: bus.vx - fx * 9, vz: bus.vz - fz * 9, drag: 0.5 });
      if (Math.random() < dt * 12) this.effects.sparks_(e.x, e.y + 0.2, e.z, 3, { vx: bus.vx - fx * 6, vz: bus.vz - fz * 6, speed: 4 });
      if (run.onboard > 0 && bus.speed > 26) this._voice('boost', 0.4);
    }
    // 宙に浮いている・速く走っている間もゲージが溜まる
    if (bus.airborne) {
      this._addBoost(BOOST.air * dt);
      this._rough('air', dt);
      if (run.onboard > 0) this._voice('air', 0.5);
    } else if (bus.speed > 16.7) this._addBoost(BOOST.cruise * dt);
    // ニアミス：車のすぐ横を速く抜けた
    if (bus.speed > 12 && !bus.airborne) {
      const fx = Math.sin(bus.h), fz = Math.cos(bus.h);
      for (const car of this.traffic.cars) {
        if (car.state !== 'drive' || (car.nearCd || 0) > run.t) continue;
        const rx = car.x - bus.x, rz = car.z - bus.z;
        const along = rx * fx + rz * fz;
        if (Math.abs(along) > 6) continue;
        const lat = Math.abs(-rx * fz + rz * fx);
        if (lat < 1.9 || lat > 3.3) continue;
        const rel = Math.hypot(bus.vx - (car.vx || 0), bus.vz - (car.vz || 0));
        if (rel < 9) continue;
        car.nearCd = run.t + 4;
        run.nearMiss++;
        this._addBoost(BOOST.nearMiss);
        this._rough('near');
        this._heat(POLICE.nearMiss);
        this._floatWorld(car.x, 2.5, car.z, 'ニアミス！', 'fare');
        if (run.onboard > 0) this._voice('near', 0.6);
      }
    }
    run.exhaustT -= dt;
    if (input.throttle && bus.speed < 10 && run.exhaustT <= 0) {
      run.exhaustT = 0.09;
      const e = bus.exhaustPos();
      this.effects.exhaust(e.x, e.y, e.z, -Math.sin(bus.h) * 1.5, -Math.cos(bus.h) * 1.5);
    }
    // 雨の日はタイヤから水しぶき
    if (this.atmo.rainy && bus.speed > 7 && !bus.airborne && Math.random() < dt * (3 + bus.speed * 0.5)) {
      for (const w of bus.rearWheels()) this.effects.puffs_(w.x, w.y + 0.15, w.z, 1, ['#eef3f7', '#dfe8ef', '#ffffff'], { spread: 0.25, rise: 0.5, size: [0.1, 0.2], grow: 3, life: [0.22, 0.4], vx: bus.vx * 0.2, vz: bus.vz * 0.2, drag: 4 });
    }
    // 電車にはねられたバスの煙
    if (run.smokeT > 0) {
      run.smokeT -= dt;
      if (Math.random() < dt * 14) this.effects.wreckSmoke(bus.x + (Math.random() - 0.5) * 3, bus.z + (Math.random() - 0.5) * 3);
    }
    // 事故車の煙
    for (const car of this.traffic.cars) {
      if ((car.state === 'fly' || car.state === 'sink') && Math.random() < dt * 6) this.effects.wreckSmoke(car.x, car.z);
    }
    // 乗客のひとこと
    run.voiceCd -= dt;
    run.fastCd -= dt;
    if (run.onboard > 0 && Math.abs(bus._aLat) > 8.5 && bus.speed > 8) this._voice('turn', 0.7);
    if (run.onboard > 0 && bus.speed > 19 && run.fastCd <= 0) {
      run.fastCd = 15;
      this._voice('fast', 1);
    }
    // 実績（走りから判定できるもの）
    if (bus.speed * 3.6 >= 72) this._unlock('speed');
    const c = Math.floor(bus.x / TILE), r = Math.floor(bus.z / TILE);
    if (tileAt(c, r) === T.ALLEY) {
      const k = ALLEYS.findIndex((a) => c >= a.rect[0] && c <= a.rect[2] && r >= a.rect[1] && r <= a.rect[3]);
      if (k >= 0 && !run.alleys.has(k)) {
        run.alleys.add(k);
        this.hud.toast(`近道：${ALLEYS[k].name}`, 'info');
        if (run.alleys.size === ALLEYS.length) this._unlock('alleys');
      }
    }
    // 動けなくなったときのヒント
    if (input.throttle && bus.speed < 0.3 && run.serving < 0) {
      run.stuckT += dt;
      if (run.stuckT > 2.5) this._hint('stuck');
    } else run.stuckT = 0;
  }

  /** バスの上に乗客のひとこと（chance で間引き、force でクールダウン無視） */
  _voice(kind, chance = 1, force = false) {
    const run = this.run;
    if (!run || this.state !== 'playing' && this.state !== 'result') return;
    if (!force && run.voiceCd > 0) return;
    if (Math.random() > chance) return;
    run.voiceCd = 3;
    const v = new THREE.Vector3(this.bus.x, 4.2, this.bus.z).project(this.camera);
    if (v.z > 1) return;
    this.hud.bubble((v.x * 0.5 + 0.5) * this.viewW + (Math.random() - 0.5) * 60, (-v.y * 0.5 + 0.5) * this.viewH, pickOne(VOICES[kind]));
  }

  _hint(id) {
    if (this.autopilot || this.settings.hints === false) return;
    if (this.run && this.run.rampage && id in RAMPAGE_HINTS) {
      id = RAMPAGE_HINTS[id];
      if (!id) return;
    }
    // 飛んでいる間は画面をふさがない：着地してから出す
    if (this.bus.airborne) {
      this._pendingHint = id;
      return;
    }
    const text = this.hints.take(id);
    if (text) this.hud.hint(text);
  }

  _unlock(id, toast = true) {
    if (this.autopilot) return;
    if (!unlockAchievement(id)) return;
    const a = achievementById(id);
    if (this.run) this.run.unlocked.push(id);
    if (toast && a) {
      this.hud.toast(`🏆 実績解除：${a.icon} ${a.name}`, 'achieve');
      this.audio.play('achievement', { volume: 0.7 });
    }
  }

  _updateMarker(dt) {
    const m = this.marker;
    if (!m.group.visible) return;
    const t = this.time;
    m.zoneMat.opacity = 0.22 + Math.sin(t * 4) * 0.08;
    m.arrow.position.y = 6.5 + (m.baseY || 0) + Math.sin(t * 3) * 0.6;
    m.arrow.rotation.y += dt * 2;
    // 近づいたら停留所名の札は消す（画面上部の時計と重ならないように）
    const lp = m.label.position;
    m.label.visible = Math.hypot(lp.x - this.bus.x, lp.z - this.bus.z) > 38;
  }

  _updateHud() {
    const run = this.run;
    const bus = this.bus;
    this.hud.boost(run.boost, run.boosting, run.boost >= BOOST.minStart);
    if (run.rampage) return this._updateRampageHud();
    const idx = Math.min(run.next, this.stops.length - 1);
    const s = this.stops[idx];
    const st = run.stops[idx];
    const waiting = st.status === 'pending' ? st.shown : st.result ? st.result.waiting : s.wait;
    const delay = run.t - s.scheduled;
    // 距離はピタ止めの位置まで
    const tg = s.target || { x: s.zone.cx, z: s.zone.cz };
    const dx = tg.x - bus.x, dz = tg.z - bus.z;
    const dist = Math.hypot(dx, dz);
    // 進行方向に対する角度（画面上の矢印、上 = 前方）
    const fx = Math.sin(bus.h), fz = Math.cos(bus.h);
    const ang = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
    const fine = run.ledger.total();
    if (this.state === 'playing') {
      const remain = run.limit - run.t;
      // 遅れている・時間が少ないときは音楽を盛り上げる
      const rush = remain < 60 || (st.status === 'pending' && delay > -4) ? 1 : 0;
      this.audio.setRush(rush);
      if (remain <= 30 && !run.warned) {
        run.warned = true;
        this.audio.play('alarm', { volume: 0.6 });
        this.hud.toast('残り 30 秒！', 'bad');
      }
      const sec = Math.ceil(remain);
      if (sec <= 10 && sec > 0 && sec !== run.lastTick) {
        run.lastTick = sec;
        this.audio.play('tick', { volume: 0.9 });
      }
      // 次の停留所に近づいたら「次、とまります」
      if (dist < 85 && st.status === 'pending' && !run.chimed.has(idx)) {
        run.chimed.add(idx);
        this.audio.play('next_stop', { volume: 0.6 });
        this.hud.toast(s.terminal ? '次は終点、限界駅です' : '次、とまります', 'info');
        if (idx === 0) this._hint('stopZone');
      }
      this.hud.speedLines(bus.speed * 3.6);
    }
    this.hud.update({
      nextIndex: Math.max(0, run.course.indexOf(idx)),
      total: run.course.length,
      nextName: s.name,
      nextKana: s.kana,
      nextSched: RULES.startClockSec + s.scheduled,
      timeToSched: s.scheduled - run.t,
      waiting,
      initialWaiting: s.wait,
      terminal: !!s.terminal,
      leaveIn: delay >= 0 && st.status === 'pending' ? RULES.lateStepSec - (delay % RULES.lateStepSec) : null,
      arrivedDelay: st.status !== 'pending' && st.result ? st.result.delay : null,
      arrivedOnTime: !!(st.result && st.result.onTime),
      grace: RULES.onTimeGraceSec,
      dist,
      arrowDeg: (ang * 180) / Math.PI,
      clock: RULES.startClockSec + run.t,
      remain: run.limit - run.t,
      fare: run.fare,
      bonus: run.bonus,
      extra: run.skill + run.tips + run.maki,
      fine,
      speedKmh: bus.speed * 3.6,
      onboard: run.onboard,
      capacity: RULES.capacity,
    });
    // 大通り経由のおすすめルート（1秒ごとに再計算）
    this._routeT = (this._routeT || 0) - 1;
    if (this._routeT <= 0 || this._routeFor !== idx) {
      this._routeT = 30;
      this._routeFor = idx;
      const from = { c: Math.floor(bus.x / TILE), r: Math.floor(bus.z / TILE) };
      const to = { c: s.c, r: s.r };
      const hd = headingDir(bus.h);
      if (this._overshoot(s, st) != null) {
        // 少し行き過ぎただけ：街区を一周させず、真後ろ（バックで戻る）を案内する
        this._route = [{ x: bus.x, z: bus.z }, { x: s.target.x, z: s.target.z }];
        this._routeT = 8;
      } else if (inZone(s, bus.x, bus.z) || (from.c === to.c && from.r === to.r)) {
        // もう停留所の枠の中：道順は出さず、停止位置だけを結ぶ（同じタイルから探すと街区を一周してしまう）
        this._route = [{ x: bus.x, z: bus.z }, s.target ? { x: s.target.x, z: s.target.z } : { x: s.zone.cx, z: s.zone.cz }];
        this._routeT = 8;
      } else {
        const p = approachPath(from, s, false, run.blocked, hd) || approachPath(from, s, true, run.blocked, hd) || shortestPath(from, to, true);
        this._route = p ? p.path.map((t) => tileCenter(t.c, t.r)) : null;
      }
    }
    this.hud.missions(this._missions());
    // ピタ止めのガイド（停留所の手前 26m から。行き過ぎたときは 40m 先まで「バックで戻れる」を出す）
    const over = this.state === 'playing' ? this._overshoot(s, st) : null;
    let pgOn = false;
    if (this.state === 'playing' && st.status === 'pending' && run.serving < 0 && s.target && (dist < 26 || over != null)) {
      pgOn = true;
      const err = stopError(s, bus.x, bus.z);
      // 終点のロータリーは入ってくる向きが決まらないので、距離だけで案内
      const ahead = s.terminal ? -dist : this._pitaAhead(s, err);
      const back = over != null && ahead > 1.5 ? this._backKey() : null;
      this.hud.pitaGuide(ahead, !s.terminal && err.gap > 1.6 && Math.abs(ahead) < 8, back);
      if (back && ahead > 3 && bus.speed < 6 && !(run.backTold || (run.backTold = new Set())).has(idx)) {
        run.backTold.add(idx);
        this.hud.toast('行き過ぎ！ バックで戻れます', 'warn');
      }
    } else this.hud.pitaGuide(null);
    // 踏切の一時停止ガイド（ピタ止めのガイドが出ていないとき）
    const ca = this.state === 'playing' && !pgOn ? run.crApproach : null;
    if (ca) {
      this.hud.crossGuide({
        dist: ca.dist - BUS.length / 2,
        ok: !!(run.crStopped && run.crStopped.key === ca.key),
        warn: ca.c.warn,
        // 見張りのパトカーが目に入る距離（約 60m）まで来たら知らせる
        watched: run.policeOn && !!this._watcherAt(ca.c) && Math.hypot(this.police.x - bus.x, this.police.z - bus.z) < 62,
      });
    } else this.hud.crossGuide(null);
    this.minimap.draw({
      route: this._route,
      bus: { x: bus.x, z: bus.z, h: bus.h },
      next: idx,
      stopStates: run.stops.map((x) => x.status),
      cars: this.traffic.cars,
      time: this.time,
      visible: this.ui.minimapVisible(),
      closures: run.closures.map((c) => c.seg),
      rival: this.rival.state === 'race' ? { x: this.rival.x, z: this.rival.z } : null,
      police: this.police.state === 'chase' ? { x: this.police.x, z: this.police.z } : null,
      hurryTo: run.hurry.filter((h) => h.state === 'riding').map((h) => h.to),
    });
  }

  /** HUD に並べる進行中の目標（大事なものから 3 本まで。文字は短く） */
  _missions() {
    const run = this.run;
    const out = [];
    // p：小さいほど大事（追われている・時間制限のある客 → 乗っている特別客 → コンボ → 待っている客の予告）
    if (run.combo >= 1) {
      const nextBonus = comboBonus(run.combo + 1, run.mods.comboMult);
      out.push({ p: 4, cls: run.combo >= 3 ? 'combo hot' : 'combo', text: `🔥 定時コンボ ×${run.combo}　次 +¥${nextBonus.toLocaleString()}` });
    }
    for (const h of run.hurry) {
      if (h.state === 'riding') {
        const left = Math.max(0, Math.ceil(h.deadline - run.t));
        out.push({ p: 1, cls: left <= 20 ? 'hurry danger' : 'hurry', text: `🏃 急ぎ客 → ${this.stops[h.to].name}　${left}秒` });
      } else if (h.state === 'waiting' && h.from === run.next) {
        out.push({ p: 5, cls: 'hurry', text: `🏃 次の停留所に急ぎの客（チップ）` });
      }
    }
    if (this.police.state === 'chase' && run.chase) {
      out.push({ p: 0, cls: 'police', text: `🚨 追跡中 ${'★'.repeat(Math.max(1, run.stars))}　稼ぎ2倍！ ${Math.round(run.chase.dist)}m${run.tickets ? `　違反${run.tickets}件` : ''}` });
    } else if (run.heat >= 10) {
      out.push({ p: 6, cls: 'police dim', text: `👮 手配度 ${Math.round(run.heat)}/30` });
    }
    for (const sp of run.specials) {
      const to = this.stops[sp.to].name;
      if (sp.state === 'riding') {
        if (sp.type === 'vip') out.push({ p: 2, cls: sp.mood < 40 ? 'vip danger' : 'vip', text: `🎩 VIP 機嫌 ${Math.round(sp.mood)}% → ${to}` });
        else if (sp.type === 'thrill') out.push({ p: 3, cls: 'thrill', text: `🎢 スリル ${Math.floor(sp.thrill)}/${SPECIAL.thrillMax} → ${to}` });
        else out.push({ p: 3, cls: 'school', text: `🎒 団体 → ${to}（定時で）` });
      } else if (sp.state === 'waiting' && sp.from === run.next) {
        const label = { vip: '🎩 VIP', thrill: '🎢 スリル好き', school: '🎒 修学旅行の団体' }[sp.type];
        out.push({ p: 5, cls: sp.type, text: `${label}が次で待っている` });
      }
    }
    if (this.rival.state === 'race' && run.rivalTarget >= 0) {
      const s = this.stops[run.rivalTarget];
      const me = Math.hypot(s.zone.cx - this.bus.x, s.zone.cz - this.bus.z);
      const rv = Math.hypot(s.zone.cx - this.rival.x, s.zone.cz - this.rival.z);
      out.push({ p: 1, cls: 'rival', text: `🏁 ライバルと争奪戦　${me <= rv ? 'リード中' : '負けてる！'}` });
    }
    return out
      .map((m, k) => ({ ...m, k }))
      .sort((a, b) => a.p - b.p || a.k - b.k)
      .slice(0, 3);
  }

  _updateRampageHud() {
    const run = this.run;
    const bus = this.bus;
    const rp = run.rampage;
    const remain = run.limit - run.t;
    if (this.state === 'playing') {
      this.audio.setRush(remain < 40 || rp.chain >= 3 ? 1 : 0);
      const sec = Math.ceil(remain);
      if (sec <= 10 && sec > 0 && sec !== run.lastTick) {
        run.lastTick = sec;
        this.audio.play('tick', { volume: 0.9 });
      }
      this.hud.speedLines(bus.speed * 3.6);
    }
    this.hud.rampage({
      points: rp.points,
      chain: rp.chain,
      mult: rampageMultiplier(rp.chain),
      destroyed: rp.destroyed,
      window: rp.chain > 0 ? 1 - (run.t - rp.lastHitT) / RAMPAGE.comboWindow : 0,
      remain,
      clockText: formatClock(RULES.startClockSec + run.t),
      speedKmh: bus.speed * 3.6,
    });
    this.minimap.draw({
      route: null,
      bus: { x: bus.x, z: bus.z, h: bus.h },
      next: -1,
      stopStates: run.stops.map(() => 'done'),
      cars: this.traffic.cars,
      time: this.time,
      visible: this.ui.minimapVisible(),
    });
  }

  // ---------------- カメラ ----------------
  _updateCamera(dt, pose) {
    const cam = this.camera;
    const c = this.cam;
    if (this.state === 'title' || (this.state === 'result' && !this.run)) {
      // タイトル: 営業所付近をゆっくり旋回
      const a = this.time * 0.08;
      const cx = 120, cz = 90;
      cam.position.set(cx + Math.cos(a) * 95, 48, cz + Math.sin(a) * 95);
      cam.lookAt(cx, 6, cz);
      cam.fov = 55;
      cam.updateProjectionMatrix();
      this._camSnap = true;
      return;
    }
    const fx = Math.sin(pose.h), fz = Math.cos(pose.h);
    // 撮影用のカメラ指定（yaw: 0 = 真後ろ、90 = 右横、180 = 正面。spin で旋回）
    if (this.camOverride && this.state !== 'result') {
      const o = this.camOverride;
      o.t = (o.t || 0) + dt;
      const yaw = pose.h + Math.PI - ((o.yaw + (o.spin || 0) * o.t) * Math.PI) / 180;
      let want, look;
      if (o.pos) {
        // 固定カメラ（look がなければバスを見る）
        want = new THREE.Vector3(o.pos[0] + (o.drift ? o.drift[0] * o.t : 0), o.pos[1], o.pos[2] + (o.drift ? o.drift[1] * o.t : 0));
        look = o.look ? new THREE.Vector3(...o.look) : new THREE.Vector3(pose.x, 1.6, pose.z);
      } else {
        want = new THREE.Vector3(pose.x + Math.sin(yaw) * o.dist, o.height, pose.z + Math.cos(yaw) * o.dist);
        look = new THREE.Vector3(pose.x + fx * (o.lookAhead || 0), o.lookY ?? 1.6, pose.z + fz * (o.lookAhead || 0));
      }
      if (this._camSnap) {
        c.pos.copy(want);
        c.look.copy(look);
        this._camSnap = false;
      } else {
        c.pos.lerp(want, 1 - Math.exp(-dt * (o.follow || 6)));
        c.look.lerp(look, 1 - Math.exp(-dt * 10));
      }
      cam.position.copy(c.pos);
      if (c.shake > 0) {
        cam.position.x += (Math.random() - 0.5) * c.shake;
        cam.position.y += (Math.random() - 0.5) * c.shake;
        c.shake = Math.max(0, c.shake - dt * 1.6);
      }
      cam.lookAt(c.look);
      if (cam.fov !== (o.fov || 55)) {
        cam.fov = o.fov || 55;
        cam.updateProjectionMatrix();
      }
      return;
    }
    // 停留所に近づいてゆっくり走っているときは、カメラを高くして白枠を見やすくする
    let k = 0;
    const run = this.run;
    if (run && !run.rampage && this.state === 'playing') {
      const s = this.stops[Math.min(run.next, this.stops.length - 1)];
      if (s && s.target) {
        const d = Math.hypot(s.target.x - pose.x, s.target.z - pose.z);
        k = Math.max(0, Math.min(1, (28 - d) / 14)) * Math.max(0, Math.min(1, (11 - this.bus.speed) / 5));
      }
    }
    c.stopK = (c.stopK || 0) + (k - (c.stopK || 0)) * Math.min(1, dt * 2.2);
    const K = c.stopK;
    // 路地では軒先や看板にカメラが埋まらないよう、近く・高くから見下ろす
    const inAlley = tileAt(Math.floor(pose.x / TILE), Math.floor(pose.z / TILE)) === T.ALLEY ? 1 : 0;
    c.alleyK = (c.alleyK || 0) + (inAlley - (c.alleyK || 0)) * Math.min(1, dt * 2.5);
    const A = c.alleyK * (1 - K);
    let dist = 13.5 - 2.5 * K - 4 * A, height = 6.4 + 6.5 * K + 4 * A;
    if (this.state === 'result') {
      const a = this.time * 0.3;
      cam.position.set(pose.x + Math.cos(a) * 22, 13, pose.z + Math.sin(a) * 22);
      cam.lookAt(pose.x, 1.5, pose.z);
      return;
    }
    // 建物にめり込まないように手前へ
    for (let d = 2; d <= dist; d += 1) {
      const px = pose.x - fx * d, pz = pose.z - fz * d;
      if (px > 476) continue; // 峠（山の斜面）は下で高さだけ見る
      const tc = Math.floor(px / TILE), tr = Math.floor(pz / TILE);
      const rect = solidRectForTile(tc, tr);
      if (rect && px > rect.x0 - 0.5 && px < rect.x1 + 0.5 && pz > rect.z0 - 0.5 && pz < rect.z1 + 0.5) {
        dist = Math.max(5, d - 1);
        height = Math.max(height, 6.4 + (13.5 - dist) * 0.45);
        break;
      }
    }
    // 電柱がバスとカメラの間に入るなら、電柱より手前（バス寄り）にカメラを寄せる
    const poles = this.city.poles;
    if (poles) {
      for (const p of poles) {
        const rx = pose.x - p.x, rz = pose.z - p.z;
        if (Math.abs(rx) > dist + 2 || Math.abs(rz) > dist + 2) continue;
        const t = rx * fx + rz * fz; // バスから後ろ向きに測った電柱までの距離
        if (t < 2.5 || t > dist + 1) continue;
        if (Math.abs(rx * fz - rz * fx) < 1.1) {
          dist = Math.max(5, Math.min(dist, t - 1.4));
          height = Math.max(height, 6.4 + (13.5 - dist) * 0.45);
        }
      }
    }
    // ジャンプ台・跳ね橋の上では地面の高さについていく（川に落ちたときは水面より下へは潜らない）
    const gy = Math.max(-1.2, this.bus.gy);
    const want = new THREE.Vector3(pose.x - fx * dist, height + this.bus.lift + gy + this.bus.air * 0.7, pose.z - fz * dist);
    // 峠：カメラが山肌に埋まらないように
    if (want.x > 470 && want.z < 245) want.y = Math.max(want.y, groundAt(want.x, want.z) + 3.2);
    const look = new THREE.Vector3(pose.x + fx * (5 + 2 * K), 1.8 - 1.2 * K + gy + this.bus.air * 0.6, pose.z + fz * (5 + 2 * K));
    // 大ジャンプ中は横（少し後ろ）から写して、高さと飛距離を見せる
    const J = run && run.jump && run.jump.big && run.jump.side && this.state === 'playing' ? 1 : 0;
    c.airK = (c.airK || 0) + (J - (c.airK || 0)) * Math.min(1, dt * (J ? 2.6 : 1.6));
    if (c.airK > 0.01) {
      const jd = run && run.jump ? run.jump.dir : pose.h;
      const side = (run && run.jump && run.jump.side) || c.airSide || 1;
      c.airSide = side;
      const jx = Math.sin(jd), jz = Math.cos(jd);
      const alt = this.bus.gy + this.bus.air;
      const sx = pose.x - jz * side * 17 - jx * 5, sz = pose.z + jx * side * 17 - jz * 5;
      const sy = Math.max(alt + 2.5, Math.max(0, gy) + 4);
      want.lerp(new THREE.Vector3(sx, sy, sz), c.airK);
      look.lerp(new THREE.Vector3(pose.x + jx * 6, alt + 1.2, pose.z + jz * 6), c.airK);
    }
    if (this._camSnap) {
      c.pos.copy(want);
      c.look.copy(look);
      this._camSnap = false;
    } else {
      const k = 1 - Math.exp(-dt * 5.5);
      const py = c.pos.y;
      c.pos.lerp(want, k);
      // 高さは速めについていく（ジャンプで飛び上がったバスを下から見上げないように）
      c.pos.y = py + (want.y - py) * (1 - Math.exp(-dt * (this.bus.airborne || Math.abs(this.bus.gy) > 0.3 ? 9 : 5.5)));
      c.look.lerp(look, 1 - Math.exp(-dt * 9));
    }
    cam.position.copy(c.pos);
    if (c.shake > 0) {
      cam.position.x += (Math.random() - 0.5) * c.shake;
      cam.position.y += (Math.random() - 0.5) * c.shake;
      c.shake = Math.max(0, c.shake - dt * 1.6);
    }
    cam.lookAt(c.look);
    // 速いほど画角を広げる（限界突破中はさらに）。大きな衝撃の瞬間は一瞬だけ広がる
    c.punch = Math.max(0, (c.punch || 0) - dt * 2.5);
    const fov = 60 + Math.min(13, this.bus.speed * 0.42) + (this.bus.boosting ? 7 : 0) + c.punch * 9;
    c.fov += (fov - c.fov) * Math.min(1, dt * (c.punch > 0.05 ? 10 : 3));
    if (Math.abs(cam.fov - c.fov) > 0.05) {
      cam.fov = c.fov;
      cam.updateProjectionMatrix();
    }
  }
}

export { formatClock };

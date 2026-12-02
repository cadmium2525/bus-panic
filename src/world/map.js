// タイルベースの街マップ定義（描画・当たり判定・ミニマップ・経路探索で共有）
// 座標系: col → x = col * TILE、row → z = row * TILE。ミニマップでは z が下方向（北が上）。

export const TILE = 8; // 1タイル = 8m（幹線道路 = 2タイル、路地 = 1タイル）
export const N = 80; // 地図全体 80 x 80 タイル（街は 60 x 60 = 480m 四方、東の 60〜79 列は峠の山）
export const CITY_N = 60; // 街の範囲（これより東・南は街の外）
export const SIDEWALK = 2.5; // 幹線道路沿いの歩道幅 (m)

export const T = {
  SOLID: 0, // 建物・敷地
  ROAD: 1, // 幹線道路
  ALLEY: 2, // 路地（近道）
  WATER: 3, // 川
  BRIDGE: 4, // 橋
  PLAZA: 5, // 駅前ロータリー等の広場
  BANK: 6, // 河川敷の土手
};

export const isDrivableType = (t) => t === T.ROAD || t === T.ALLEY || t === T.BRIDGE || t === T.PLAZA;
export const isMainType = (t) => t === T.ROAD || t === T.BRIDGE || t === T.PLAZA;

// 幹線道路（タイル index の組）
export const V_ROADS = { A: [3, 4], B: [20, 21], C: [37, 38], D: [54, 55] };
export const H_ROADS = { r1: [3, 4], r2: [17, 18], r3: [27, 28], r4: [41, 42], r5: [54, 55] };
export const RIVER_ROWS = [30, 33];
export const BANK_ROW = 29;
export const PARK_ROWS = [34, 35];

// 路地（近道）: [c0, r0, c1, r1, 種別]。shortcut: 順路の区間を大きく短縮できる路地（入口に曲がり込むので角に標識を置かない）
export const ALLEYS = [
  { rect: [12, 5, 12, 16], kind: 'shop', name: '限界銀座商店街' },
  { rect: [22, 10, 36, 10], kind: 'house', name: '二丁目の路地' },
  { rect: [46, 19, 46, 26], kind: 'factory', name: '工場裏の工事路地', shortcut: true },
  { rect: [29, 43, 29, 53], kind: 'house', name: '南町の路地', shortcut: true },
  { rect: [5, 48, 19, 48], kind: 'danchi', name: '団地の抜け道', shortcut: true },
  { rect: [39, 10, 53, 10], kind: 'shrine', name: '参道' },
];

// 区画の用途（見た目用）: [c0, r0, c1, r1, zone]
// 後から書いたものが優先される
export const ZONES = [
  [0, 0, 59, 59, 'office'],
  [5, 5, 19, 16, 'shop'],
  [5, 5, 10, 8, 'depot'],
  [22, 5, 36, 16, 'house'],
  [39, 5, 53, 16, 'house'],
  [43, 5, 49, 9, 'shrine'],
  [5, 19, 19, 26, 'office'],
  [5, 20, 13, 26, 'cityhall'],
  [22, 19, 36, 26, 'school'],
  [39, 19, 53, 26, 'factory'],
  [0, 34, 59, 35, 'park'],
  [5, 36, 36, 40, 'mansion'],
  [39, 36, 53, 40, 'hospital'],
  [5, 43, 19, 53, 'danchi'],
  [22, 43, 36, 53, 'house'],
  [22, 43, 28, 47, 'library'],
  [39, 43, 53, 53, 'station'],
  // 線路の南側
  [39, 52, 53, 53, 'house'],
  [5, 49, 19, 49, 'park'],
  [5, 52, 19, 53, 'park'],
  // 東西に走る鉄道（道路と交わるところが踏切）
  [0, 50, 59, 51, 'rail'],
];

// 鉄道：複線の中心（z）。行 50〜51 の帯を通る
export const RAIL = { rows: [50, 51], tracks: [407.2, 411.4], z0: 401, z1: 415 };

export const PLAZAS = [[41, 43, 51, 46]]; // 限界駅 バスロータリー

// 峠道（街の東の山）：稲荷神社の先で東西の道 r1 を東へ延ばし、つづら折りで上って下り、r3 で街へ戻る。
// [c0, r0, c1, r1]（2 タイル幅）。東西の区間は北側が東行き・南側が西行き、南北の区間は西側が北行き・東側が南行き
export const MOUNTAIN_ROADS = [
  [56, 3, 77, 4], // E1：r1 の延長（東へ）
  [76, 3, 77, 10], // S1
  [60, 9, 77, 10], // W1（西へ）
  [60, 9, 61, 16], // S2
  [60, 15, 77, 16], // E2（峠）
  [76, 15, 77, 22], // S3
  [60, 21, 77, 22], // W2（西へ）
  [60, 21, 61, 28], // S4
  [56, 27, 61, 28], // W3：r3 の延長（街へ）
];
export const MOUNTAIN_H_ROWS = [[3, 4], [9, 10], [15, 16], [21, 22], [27, 28]];
export const MOUNTAIN_V_COLS = [[60, 61], [76, 77]];
export const MOUNTAIN_X0 = CITY_N * TILE; // 山はここから東（x = 480m）

function buildGrid() {
  const grid = new Uint8Array(N * N).fill(T.SOLID);
  // 街の外は 'none'（建物を建てない）
  const zone = new Array(N * N).fill('none');
  for (let r = 0; r < CITY_N; r++) for (let c = 0; c < CITY_N; c++) zone[r * N + c] = 'office';
  const set = (c, r, t) => {
    if (c >= 0 && r >= 0 && c < N && r < N) grid[r * N + c] = t;
  };
  const fill = (c0, r0, c1, r1, t) => {
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) set(c, r, t);
  };

  for (const [c0, r0, c1, r1, z] of ZONES) {
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) zone[r * N + c] = z;
  }

  // 川・土手（街の中だけ。東は山から流れてくる）
  fill(0, RIVER_ROWS[0], CITY_N - 1, RIVER_ROWS[1], T.WATER);
  fill(0, BANK_ROW, CITY_N - 1, BANK_ROW, T.BANK);

  // 東西の幹線
  for (const rows of Object.values(H_ROADS)) fill(3, rows[0], 55, rows[1], T.ROAD);

  // 南北の幹線
  const vFull = (cols) => {
    fill(cols[0], 3, cols[1], 28, T.ROAD);
    fill(cols[0], 41, cols[1], 55, T.ROAD);
  };
  for (const cols of Object.values(V_ROADS)) vFull(cols);
  // 川を渡る幹線（A と C）
  for (const cols of [V_ROADS.A, V_ROADS.C]) {
    fill(cols[0], 29, cols[1], 35, T.BRIDGE);
    fill(cols[0], 36, cols[1], 40, T.ROAD);
  }

  for (const a of ALLEYS) {
    const [c0, r0, c1, r1] = a.rect;
    fill(c0, r0, c1, r1, T.ALLEY);
  }
  for (const [c0, r0, c1, r1] of PLAZAS) fill(c0, r0, c1, r1, T.PLAZA);
  // 峠道
  for (const [c0, r0, c1, r1] of MOUNTAIN_ROADS) fill(c0, r0, c1, r1, T.ROAD);

  return { grid, zone };
}

const built = buildGrid();
export const grid = built.grid;
export const zoneGrid = built.zone;

export function tileAt(c, r) {
  if (c < 0 || r < 0 || c >= N || r >= N) return T.SOLID;
  return grid[r * N + c];
}
export function zoneAt(c, r) {
  if (c < 0 || r < 0 || c >= N || r >= N) return 'office';
  return zoneGrid[r * N + c];
}
export function tileAtWorld(x, z) {
  return tileAt(Math.floor(x / TILE), Math.floor(z / TILE));
}
export const tileCenter = (c, r) => ({ x: (c + 0.5) * TILE, z: (r + 0.5) * TILE });

// 非走行タイルの当たり判定矩形（幹線沿いは歩道ぶん内側に縮める）
export function solidRectForTile(c, r) {
  const t = tileAt(c, r);
  if (isDrivableType(t)) return null;
  let x0 = c * TILE, x1 = (c + 1) * TILE, z0 = r * TILE, z1 = (r + 1) * TILE;
  // 歩道は幹線道路・広場に面した側のみ（橋の脇は欄干＝壁）
  const insetFor = (nt) => {
    if (t === T.SOLID && (nt === T.ROAD || nt === T.PLAZA)) return SIDEWALK;
    return 0;
  };
  x0 += insetFor(tileAt(c - 1, r));
  x1 -= insetFor(tileAt(c + 1, r));
  // 土手は北側（川沿い道路側）に1.4mの路肩
  z0 += t === T.BANK && tileAt(c, r - 1) === T.ROAD ? 1.4 : insetFor(tileAt(c, r - 1));
  z1 -= insetFor(tileAt(c, r + 1));
  return { x0, z0, x1, z1 };
}

// 4近傍の経路探索（タイル単位）。allowAlley=false で幹線のみ。
export function shortestPath(from, to, allowAlley = true, blocked = null) {
  const ok0 = (t) => (allowAlley ? isDrivableType(t) : isMainType(t));
  const ok = blocked ? (t, i) => ok0(t) && !blocked.has(i) : ok0;
  const start = from.r * N + from.c;
  const goal = to.r * N + to.c;
  const dist = new Int32Array(N * N).fill(-1);
  const prev = new Int32Array(N * N).fill(-1);
  const q = [start];
  dist[start] = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const cur = q[qi];
    if (cur === goal) break;
    const c = cur % N, r = (cur / N) | 0;
    const nb = [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]];
    for (const [nc, nr] of nb) {
      if (nc < 0 || nr < 0 || nc >= N || nr >= N) continue;
      const ni = nr * N + nc;
      if (dist[ni] >= 0 || !ok(grid[ni], ni)) continue;
      dist[ni] = dist[cur] + 1;
      prev[ni] = cur;
      q.push(ni);
    }
  }
  if (dist[goal] < 0) return null;
  const path = [];
  for (let i = goal; i !== -1; i = prev[i]) path.push({ c: i % N, r: (i / N) | 0 });
  path.reverse();
  return { tiles: dist[goal], path };
}

// 車線（左側通行）: 東西の道は北側が東行き・南側が西行き、南北の道は東側が南行き・西側が北行き
const H_LANE = new Int8Array(N).fill(-1); // 行 → 0: 北側（東行き） / 1: 南側（西行き）
const V_LANE = new Int8Array(N).fill(-1); // 列 → 0: 西側（北行き） / 1: 東側（南行き）
for (const [a, b] of Object.values(H_ROADS)) { H_LANE[a] = 0; H_LANE[b] = 1; }
for (const [a, b] of Object.values(V_ROADS)) { V_LANE[a] = 0; V_LANE[b] = 1; }
// 峠道の車線（東西の行は、街の中の同じ行の路地などに影響しないよう街の外だけで使う）
const MH_LANE = new Int8Array(N).fill(-1);
for (const [a, b] of MOUNTAIN_H_ROWS) { MH_LANE[a] = 0; MH_LANE[b] = 1; }
for (const [a, b] of MOUNTAIN_V_COLS) { V_LANE[a] = 0; V_LANE[b] = 1; }
const isLaneRoad = (t) => t === T.ROAD || t === T.BRIDGE;

/**
 * タイル (c, r) へ向き [dc, dr] で入るときの車線の判定。
 * 戻り値: 'ok' | 'wrong'（逆走）| 'cross'（車線をまたぐ：車線変更・脇道からの右折）| 'free'（路地・広場）
 */
export function laneCheck(c, r, dc, dr) {
  if (!isLaneRoad(tileAt(c, r))) return 'free';
  if (dr === 0) {
    const l = c >= CITY_N - 4 ? Math.max(H_LANE[r], MH_LANE[r]) : H_LANE[r];
    if (l < 0) return 'cross';
    return (dc > 0 ? l === 0 : l === 1) ? 'ok' : 'wrong';
  }
  const l = V_LANE[c];
  if (l < 0) return 'cross';
  return (dr > 0 ? l === 1 : l === 0) ? 'ok' : 'wrong';
}

/**
 * 向きを考えた経路探索（タイル × 向き × 直前の曲がり の Dijkstra）。
 * - 左側通行の車線を守る（逆走は大きなコスト、車線をまたぐのは少しのコスト）
 * - U ターンはしない：真後ろへの移動も、同じ向きに続けて曲がる折り返し（数マス以内に右・右など）もしない
 * - 曲がるたびに turnCost タイル分のコストを足す（遠回りでも曲がりの少ない道を選ぶ）
 * startDir: いまの進行方向 [dc, dr]（null なら自由）、endDir: ゴールのタイルに入るときの向き（null なら自由）
 * 戻り値: { tiles: 移動したタイル数, turns: 曲がった回数, path: [{c, r}, ...] } または null
 */
const TURN_GAP = 3; // 同じ向きに曲がるのは、前の曲がりからこのマス数より後
const PH = TURN_GAP * 2 + 1; // 直前の曲がりの状態: 0 = なし、1..K = 右回りに曲がってから k マス、K+1..2K = 左回り
export function drivePath(
  from,
  to,
  { allowAlley = false, blocked = null, startDir = null, endDir = null, turnCost = 1.5, wrongLaneCost = 8, crossCost = 2 } = {},
) {
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const dirIndex = (d) => (d ? DIRS.findIndex(([a, b]) => a === d[0] && b === d[1]) : -1);
  const ok0 = (t) => (allowAlley ? isDrivableType(t) : isMainType(t));
  const S = N * N * 4 * PH;
  const cost = new Float64Array(S).fill(Infinity);
  const prev = new Int32Array(S).fill(-1);
  const start = from.r * N + from.c;
  const goal = to.r * N + to.c;
  const sd = dirIndex(startDir);
  const ed = dirIndex(endDir);
  const enc = (tile, d, ph) => (tile * 4 + d) * PH + ph;
  // 二分ヒープ（[cost, state]）
  const heap = [];
  const push = (c, s) => {
    heap.push([c, s]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  // 出発: 向きが決まっていればその向き、なければ 4 方向どれでも
  for (let d = 0; d < 4; d++) {
    if (sd >= 0 && d !== sd) continue;
    const s = enc(start, d, 0);
    cost[s] = 0;
    push(0, s);
  }
  let found = -1;
  while (heap.length) {
    const [c0, s] = pop();
    if (c0 > cost[s]) continue;
    const ph = s % PH, td = (s - ph) / PH;
    const tile = td >> 2, d = td & 3;
    if (tile === goal && tile !== start && (ed < 0 || d === ed)) {
      found = s;
      break;
    }
    const tc = tile % N, tr = (tile / N) | 0;
    const fromMain = isLaneRoad(grid[tile]);
    for (let nd = 0; nd < 4; nd++) {
      if (((nd + 2) & 3) === d) continue; // 真後ろには行かない
      let nph;
      if (nd === d) nph = ph === 0 || ph === TURN_GAP || ph === TURN_GAP * 2 ? 0 : ph + 1;
      else {
        const cw = nd === ((d + 1) & 3); // 右回り（東→南→西→北）
        if (cw ? ph >= 1 && ph <= TURN_GAP : ph > TURN_GAP) continue; // 同じ向きに続けて曲がる＝折り返し
        nph = cw ? 1 : TURN_GAP + 1;
      }
      const nc = tc + DIRS[nd][0], nr = tr + DIRS[nd][1];
      if (nc < 0 || nr < 0 || nc >= N || nr >= N) continue;
      const ni = nr * N + nc;
      if (!ok0(grid[ni]) || (blocked && blocked.has(ni) && ni !== goal)) continue;
      const lane = laneCheck(nc, nr, DIRS[nd][0], DIRS[nd][1]);
      const nc0 =
        c0 + 1 + (nd !== d ? turnCost : 0) + (lane === 'wrong' ? wrongLaneCost : 0) + (lane === 'cross' && fromMain ? crossCost : 0);
      const ns = enc(ni, nd, nph);
      if (nc0 < cost[ns]) {
        cost[ns] = nc0;
        prev[ns] = s;
        push(nc0, ns);
      }
    }
  }
  if (found < 0) return null;
  const states = [];
  for (let s = found; s !== -1; s = prev[s]) states.push(s);
  states.reverse();
  const tileOf = (s) => Math.floor(s / PH) >> 2;
  const dirOf = (s) => Math.floor(s / PH) & 3;
  const path = states.map((s) => ({ c: tileOf(s) % N, r: (tileOf(s) / N) | 0 }));
  let turns = 0, wrong = 0;
  for (let i = 1; i < states.length; i++) {
    if (dirOf(states[i]) !== dirOf(states[i - 1])) turns++;
    const a = path[i - 1], b = path[i];
    if (laneCheck(b.c, b.r, b.c - a.c, b.r - a.r) === 'wrong') wrong++;
  }
  return { tiles: path.length - 1, turns, wrong, path };
}

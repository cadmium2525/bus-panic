// ゴースト対戦：自分の走り（ゴースト）と運行の条件（乱数の種・モード・天気）を URL に詰めて、友だちに挑戦状を送る。
// 受け取った人は同じ条件で走り、相手のゴーストと停留所ごとのタイム差で勝負する。サーバーは使わない（URL だけで完結）。

const VER = 1;
export const VS_STEP = 0.5; // ゴーストの記録間隔（秒）
const Q = 2; // 位置は 0.5m 単位

// ---- バイト列の小道具 ----
function pushVar(out, n) {
  n = Math.max(0, Math.floor(n));
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
}
function readVar(buf, pos) {
  let n = 0, mul = 1, b;
  do {
    if (pos.i >= buf.length) throw new Error('short');
    b = buf[pos.i++];
    n += (b & 0x7f) * mul;
    mul *= 128;
  } while (b & 0x80);
  return n;
}
const zig = (n) => (n >= 0 ? n * 2 : -n * 2 - 1);
const unzig = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);

function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function pipe(bytes, Stream, kind) {
  const cs = new Stream(kind);
  const w = cs.writable.getWriter();
  // 壊れたデータのときの失敗は読み出し側で受ける（書き込み側は握りつぶす）
  w.write(bytes).catch(() => {});
  w.close().catch(() => {});
  const chunks = [];
  const r = cs.readable.getReader();
  for (;;) {
    const { value, done } = await r.read();
    if (done) break;
    chunks.push(value);
  }
  const len = chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
const canZip = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

/**
 * ゴーストの記録（GhostRecorder.data：0.1 秒ごとの x*10, z*10, h*1000）を 0.5 秒ごと・0.5m 単位に間引く
 */
export function thinGhost(data, srcStep = 0.1) {
  const every = Math.max(1, Math.round(VS_STEP / srcStep));
  const pts = [];
  for (let i = 0; i < data.length / 3; i += every) pts.push([Math.round((data[i * 3] / 10) * Q), Math.round((data[i * 3 + 1] / 10) * Q)]);
  return pts;
}

/** 挑戦状を文字列にする（meta：条件と成績、pts：thinGhost の結果） */
export async function encodeChallenge(meta, pts) {
  const out = [VER];
  const json = new TextEncoder().encode(JSON.stringify(meta));
  pushVar(out, json.length);
  for (const b of json) out.push(b);
  pushVar(out, pts.length);
  if (pts.length) {
    pushVar(out, zig(pts[0][0]));
    pushVar(out, zig(pts[0][1]));
    for (let i = 1; i < pts.length; i++) {
      pushVar(out, zig(pts[i][0] - pts[i - 1][0]));
      pushVar(out, zig(pts[i][1] - pts[i - 1][1]));
    }
  }
  let bytes = new Uint8Array(out);
  if (canZip()) {
    try {
      return 'z' + toB64url(await pipe(bytes, CompressionStream, 'deflate-raw'));
    } catch (_) {
      /* 圧縮できなければそのまま */
    }
  }
  return 'r' + toB64url(bytes);
}

/** 挑戦状を読む。読めなければ null */
export async function decodeChallenge(code) {
  try {
    if (!code || code.length < 4) return null;
    let bytes = fromB64url(code.slice(1));
    if (code[0] === 'z') {
      if (!canZip()) return { error: 'この端末のブラウザでは挑戦状を開けません（ブラウザを最新にしてください）' };
      bytes = await pipe(bytes, DecompressionStream, 'deflate-raw');
    } else if (code[0] !== 'r') return null;
    const pos = { i: 0 };
    if (bytes[pos.i++] !== VER) return null;
    const jl = readVar(bytes, pos);
    const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(pos.i, pos.i + jl)));
    pos.i += jl;
    const n = readVar(bytes, pos);
    const pts = [];
    let x = 0, z = 0;
    for (let i = 0; i < n; i++) {
      const dx = unzig(readVar(bytes, pos)), dz = unzig(readVar(bytes, pos));
      x = i ? x + dx : dx;
      z = i ? z + dz : dz;
      pts.push([x / Q, z / Q]);
    }
    return { ...meta, pts };
  } catch (_) {
    return null;
  }
}

/** GhostBus が読める形（0.5 秒ごとの x*10, z*10, h*1000）にする。向きは前後の位置から */
export function challengeGhost(ch) {
  const p = ch.pts;
  const d = [];
  let h = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    if (dx * dx + dz * dz > 0.3) h = Math.atan2(dx, dz);
    d.push(Math.round(p[i][0] * 10), Math.round(p[i][1] * 10), Math.round(h * 1000));
  }
  return { v: 1, step: VS_STEP, total: ch.sc, d };
}

/** ニックネームを URL に入れても困らない長さ・文字に */
export function cleanName(s) {
  return String(s || '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, 10);
}

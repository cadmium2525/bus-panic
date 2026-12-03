// 路線：限界本線（昼の街）・深夜の繁華街線（夜の街から終電の駅へ）・峠線（山の上り下り）。
// 路線は URL（?route=night など）で選ぶ。停留所・出発地点・天気・ランクの基準が路線ごとに変わる。
import { TILE } from '../world/map.js';

// c,r: 停留所のある車線タイル / curb: 歩道側の方角 / wait: 初期待機人数 / off: 降車人数
// 左側通行で U ターンせずに回れる順路。工場前・南町・新町の 3 区間は、路地を抜けると本線より大きく短縮できる
const MAIN_STOPS = [
  { name: '限界営業所前', kana: 'げんかいえいぎょうしょまえ', c: 9, r: 4, curb: 'S', wait: 6, off: 0 },
  { name: '銀座商店街', kana: 'ぎんざしょうてんがい', c: 4, r: 9, curb: 'E', wait: 14, off: 2 },
  { name: '市役所前', kana: 'しやくしょまえ', c: 4, r: 21, curb: 'E', wait: 13, off: 6 },
  { name: '限界小学校前', kana: 'げんかいしょうがっこうまえ', c: 29, r: 27, curb: 'N', wait: 9, off: 5 },
  { name: '工場前', kana: 'こうじょうまえ', c: 43, r: 18, curb: 'S', wait: 12, off: 7 },
  { name: '北町二丁目', kana: 'きたまちにちょうめ', c: 37, r: 11, curb: 'W', wait: 11, off: 6 },
  { name: '稲荷神社前', kana: 'いなりじんじゃまえ', c: 46, r: 3, curb: 'N', wait: 10, off: 6 },
  { name: '東町一丁目', kana: 'ひがしまちいっちょうめ', c: 55, r: 11, curb: 'E', wait: 8, off: 6 },
  { name: '市民病院前', kana: 'しみんびょういんまえ', c: 38, r: 37, curb: 'E', wait: 15, off: 14 },
  { name: '南町', kana: 'みなみまち', c: 33, r: 54, curb: 'N', wait: 10, off: 9 },
  { name: '東町', kana: 'ひがしまち', c: 54, r: 46, curb: 'W', wait: 9, off: 8 },
  { name: '図書館前', kana: 'としょかんまえ', c: 24, r: 42, curb: 'S', wait: 12, off: 10 },
  { name: '団地中央', kana: 'だんちちゅうおう', c: 4, r: 46, curb: 'E', wait: 16, off: 9 },
  { name: '新町', kana: 'しんまち', c: 28, r: 41, curb: 'N', wait: 10, off: 10 },
  { name: '限界駅（終点）', kana: 'げんかいえき', c: 46, r: 45, curb: 'N', wait: 0, off: 999, terminal: true },
];

const TERMINAL = MAIN_STOPS[MAIN_STOPS.length - 1];

// 深夜の繁華街線：夜の街で飲み帰りの客を拾い、終電の出る限界駅へ（跳ね橋を渡る）
const NIGHT_STOPS = [
  { name: '営業所前（深夜）', kana: 'えいぎょうしょまえ', c: 9, r: 4, curb: 'S', wait: 5, off: 0 },
  { name: 'いざかや横丁', kana: 'いざかやよこちょう', c: 4, r: 13, curb: 'E', wait: 14, off: 2 },
  { name: '繁華街入口', kana: 'はんかがいいりぐち', c: 12, r: 17, curb: 'N', wait: 15, off: 4 },
  { name: 'カラオケ前', kana: 'からおけまえ', c: 29, r: 17, curb: 'N', wait: 13, off: 6 },
  { name: 'ネオン通り', kana: 'ねおんどおり', c: 37, r: 13, curb: 'W', wait: 12, off: 7 },
  { name: '屋台村', kana: 'やたいむら', c: 48, r: 3, curb: 'N', wait: 11, off: 8 },
  { name: '東町ナイトクラブ前', kana: 'ひがしまちないとくらぶまえ', c: 55, r: 21, curb: 'E', wait: 12, off: 9 },
  { name: '夜間救急センター前', kana: 'やかんきゅうきゅうせんたーまえ', c: 38, r: 37, curb: 'E', wait: 13, off: 11 },
  { name: '駅前飲み屋街', kana: 'えきまえのみやがい', c: 44, r: 41, curb: 'N', wait: 10, off: 12 },
  { ...TERMINAL, name: '限界駅（終電）', kana: 'げんかいえき' },
];

// 峠線：稲荷神社の先から山へ。つづら折りを上って峠の茶屋、下って温泉街、ふもとから街へ戻って限界駅
const TOUGE_STOPS = [
  { name: '稲荷神社前', kana: 'いなりじんじゃまえ', c: 46, r: 3, curb: 'N', wait: 7, off: 0 },
  { name: '峠入口', kana: 'とうげいりぐち', c: 62, r: 3, curb: 'N', wait: 8, off: 3 },
  { name: '見晴らし台', kana: 'みはらしだい', c: 68, r: 10, curb: 'S', wait: 9, off: 5 },
  { name: '峠の茶屋', kana: 'とうげのちゃや', c: 68, r: 15, curb: 'N', wait: 10, off: 7 },
  // downhill：この停留所までの区間は峠の下り（ドリフト代 2 倍の「下りドリフト区間」）
  { name: '温泉街', kana: 'おんせんがい', c: 68, r: 22, curb: 'S', wait: 14, off: 8, downhill: true },
  { name: '山のふもと', kana: 'やまのふもと', c: 58, r: 28, curb: 'S', wait: 9, off: 7, downhill: true },
  { name: '工場前', kana: 'こうじょうまえ', c: 43, r: 18, curb: 'S', wait: 11, off: 6 },
  { name: '市民病院前', kana: 'しみんびょういんまえ', c: 38, r: 37, curb: 'E', wait: 12, off: 10 },
  { name: '東町', kana: 'ひがしまち', c: 54, r: 46, curb: 'W', wait: 9, off: 8 },
  TERMINAL,
];

export const ROUTES = {
  main: {
    id: 'main',
    name: '限界本線',
    short: '本線',
    icon: '🚌',
    desc: '昼の街をぐるっと 15 停留所（約 7 分）',
    stops: MAIN_STOPS,
    // 営業所の前（東行き車線の 1 本南＝西行き車線）から西向きに出発。最初の停留所まで約 60m（慌てずに止まれる距離）
    start: { c: 17, r: 4, x: 17 * TILE + 4, z: 4.5 * TILE, heading: -Math.PI / 2 },
    weather: null, // くじ
    scheduleMul: 1,
    rankScale: 1,
  },
  night: {
    id: 'night',
    name: '深夜の繁華街線',
    short: '繁華街線',
    icon: '🌃',
    desc: '夜の街から終電の駅へ 10 停留所（約 5 分）',
    stops: NIGHT_STOPS,
    start: { c: 17, r: 4, x: 17 * TILE + 4, z: 4.5 * TILE, heading: -Math.PI / 2 },
    weather: ['night', 'night', 'night', 'nightrain'],
    // 上級者向け：時刻表の想定速度を少し締め、S には跳ね橋ジャンプや振り切りのような「芸」が要る
    scheduleMul: 1.06,
    rankScale: 0.85,
  },
  touge: {
    id: 'touge',
    name: '峠線',
    short: '峠線',
    icon: '⛰️',
    desc: 'つづら折りの峠を上って下る 10 停留所（約 5 分）',
    stops: TOUGE_STOPS,
    // 稲荷神社の手前（東行き車線）から東向きに出発
    start: { c: 40, r: 3, x: 40 * TILE + 4, z: 3.5 * TILE, heading: Math.PI / 2 },
    weather: ['day', 'day', 'dusk', 'rain'],
    scheduleMul: 1.06,
    rankScale: 0.85,
  },
};

/** URL の ?route= から路線を決める（なければ本線） */
export function routeIdFromUrl() {
  try {
    const id = new URLSearchParams(globalThis.location ? globalThis.location.search : '').get('route');
    return ROUTES[id] ? id : 'main';
  } catch (_) {
    return 'main';
  }
}

export const ROUTE = ROUTES[routeIdFromUrl()];

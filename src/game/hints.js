// 初めて遊ぶ人向けのヒント（一度見たものは表示しない）
const KEY = 'genkai-bus:hints:v1';

export const HINTS = {
  start: 'アクセル（W / ↑ / 右下のボタン）で発車！ 最初の停留所はすぐそこです',
  stopZone: '光の柱の下（白い枠）でぴったり止まろう。止まった位置でピタ止めを判定。乗降が終わるまで発車できません',
  late: '定刻を過ぎると 10 秒ごとに待ち客が 1 人帰ります。地図の黄色い点線が大通りのおすすめルート',
  penalty: 'ぶつけると罰金！ 路地は近道ですが障害物だらけ。急ブレーキも乗客に怒られます',
  stuck: '動けなくなったら R キー（右上の ↺）で路面に戻れます（¥1,000）',
  brake: 'ブレーキは長く踏むほど強くなります。早めに軽く踏むと急ブレーキになりません',
  pita: '標柱横の白い枠にピタッと止めるとボーナス！ 定時到着が続くとコンボで定時ボーナスが増えます',
  crossing: '踏切はカンカン鳴ったら止まって待とう。遮断機を突破すると ¥2,000、電車にぶつかると大惨事',
  rival: 'ライバル「ギリギリ交通」が 2 つ先の停留所の客を狙っています！ 寄り道せずに先回りすれば +¥1,000',
  hurry: '急ぎのお客さん！ 時間内に目的の停留所まで運ぶとチップがもらえます',
  closure: '工事で通行止めの道があります。地図の ✕ を避けて回り道しよう',
  boost: '限界突破ゲージが溜まってきた！ Shift（スマホは🔥ボタン）を押すと、ゲージがなくなるまで自動で全開加速、最高 120km/h！ 指はハンドルとドリフトに使えます（ブレーキで解除）。ゲージはドリフト・ニアミス・破壊で溜まる',
  police: 'パトカーに追われている！ 追われている間は稼ぎ 2 倍（運賃もドリフト代も）。乗降中と遮断機待ちのあいだは手を出してこないので、発車ダッシュで引き離そう。遠くへ離れるか路地に逃げ込めば振り切れる。止まると御用（罰金）',
  bridge: '跳ね橋が上がる！ 遮断機の手前で止まって待てば、待った秒数だけ時刻表をずらす（遅れにならない）。上がりかけの橋なら勢いで飛べるが、上がりきった橋は限界突破でないと届かない（最大 +¥6,000）。届かなければ川へドボン',
  ramp: '黄色と黒のジャンプ台！ 速く突っ込むほど遠くへ飛べる（ジャンプ代 最大 ¥3,000）',
  drift: 'スペース（スマホは「ドリフト」）でサイドブレーキ。アクセルとハンドルを入れたまま放すと、そのまま滑り続けます',
  // 暴走モード用（停留所の話はしない）
  rampStart: '暴走モード！ 2 分間、街の物を壊しまくれ。違う種類の物を続けて壊すとコンボ倍率アップ',
  rampPolice: 'パトカーに追われている間は破壊点 2 倍！ 止まると御用（コンボが途切れて減点）。遠くへ離れるか路地に逃げ込めば振り切れてボーナス',
};

/** 暴走モードで出すヒント（停留所・時刻表の話は出さない。null は出さない） */
export const RAMPAGE_HINTS = { start: 'rampStart', police: 'rampPolice', stopZone: null, late: null, pita: null, rival: null, hurry: null, closure: null, bridge: null, penalty: null, brake: null };

function read() {
  try {
    return JSON.parse(window.localStorage.getItem(KEY) || '{}') || {};
  } catch (_) {
    return {};
  }
}

export class Hints {
  constructor() {
    this.seen = read();
  }
  /** まだ見ていなければ文言を返して既読にする */
  take(id) {
    if (this.seen[id] || !HINTS[id]) return null;
    this.seen[id] = 1;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(this.seen));
    } catch (_) {
      /* noop */
    }
    return HINTS[id];
  }
  reset() {
    this.seen = {};
    try {
      window.localStorage.removeItem(KEY);
    } catch (_) {
      /* noop */
    }
  }
}

// ゲーム全体の調整値（企画書の初期案をベースに、バランステストで調整する前提）

export const RULES = {
  farePerPassenger: 250, // 1人乗車につき250円（仮値）
  lateStepSec: 10, // 予定時刻を超えると10秒ごとに待機客が1人減る
  onTimeBonus: 500, // 定時到着ボーナス（1停留所あたり）
  comboStep: 250, // 定時コンボ 1 回ごとの上乗せ
  comboMaxBonus: 2000, // 定時ボーナスの上限（コンボ 7 回目以降）
  pita: { perfect: 500, great: 250, good: 100 }, // ピタ止めボーナス
  hurryTip: 2000, // 急ぎの客を間に合わせたときのチップ
  maki: { freeSec: 2, perSec: 150, max: 3000 }, // 巻きボーナス：区間を時刻表の想定より速く走ると 1 秒 ¥150（最初の 2 秒はなし、1 区間 ¥3,000 まで）
  rivalWin: 1000, // ライバルより先に停留所に着いたボーナス
  crossingPenalty: 2000, // 遮断機が下りている踏切に入った（踏切無視）
  crossingSlackSec: 5, // 踏切 1 か所ごとの時刻表の余裕（電車待ち。残りは区間ごとの余裕として全体に配っている）
  crossingStopSec: 4, // 踏切の手前の一時停止（止まって走り出すまで）。時刻表に 1 か所ごとに足す
  crossStopBonus: 200, // 踏切で一時停止して渡った（運転技術）
  crossWatchBonus: 500, // 見張りのパトカーの前で一時停止（模範運転、上乗せ）
  trainCrashPenalty: 10000, // 電車との接触事故（その他ペナルティ）
  onTimeGraceSec: 5, // 遅延がこの秒数以下なら「定時」
  allStopsBonus: 5000, // 全停留所制覇ボーナス
  resetPenalty: 1000, // R: 路面復帰ペナルティ
  impactPenalty: 500, // 激しい衝撃で乗客転倒（急停止・衝撃）
  impactSpeedKmh: 28, // この速度以上の減速を伴う衝突で乗客転倒
  suddenBrakePenalty: 300, // 急ブレーキ（満足度減点の代わりに「その他ペナルティ」）
  suddenBrakeKmh: 50, // この速度以上で
  suddenBrakeDecel: 11.5, // この減速度（m/s²）を超えた状態が
  suddenBrakeSec: 0.45, // この秒数続くと急ブレーキ
  suddenBrakeFreeWarnings: 2, // 最初の何回かは注意だけ（罰金なし）
  stopSpeedKmh: 1.2, // 停留所の枠内でこの速度以下（ほぼ停止）になったら到着
  missHoldSec: 1.1, // 停止位置が大きくずれているときは、この秒数止まったままで到着（その前に動けば止め直せる）
  goodHoldSec: 0.7, // 「まあまあ」（1.5〜3m のずれ）のときの待ち時間
  dwellBaseSec: 1.2, // 乗降処理の基本時間
  dwellPerPersonSec: 0.12, // 1人あたりの乗降時間
  capacity: 75, // 定員（立ち客込み）
  timeLimitMarginSec: 75, // 終点の定刻 + この秒数 = 制限時間
  startClockSec: 8 * 3600, // 8:00:00 発
  // 時刻表：大通りを丁寧に走る人（自動運転より 6% ほど遅い）がだいたい定時になるように。余裕が序盤だけ・終盤だけに偏らない
  scheduleSpeed: 12.7, // 想定速度 (m/s)
  scheduleLegSec: 4.6, // 区間ごとの発進・減速のぶん（踏切待ちの余裕の一部を含む）
  scheduleTurnSec: 1.3, // 曲がり角 1 つあたりのロス
  scheduleUpSec: 0.15, // 上り坂：1m 上るごとに足す秒数（峠）
  scheduleDownSec: 0.05, // 下り坂：1m 下るごとに引く秒数
  scheduleDwellSec: 4, // 停車時間の既定値（停留所ごとの乗降人数から計算できないとき）
  scheduleDwellExtraSec: 0.5, // 乗降時間に足す余裕
  terminalExtraSec: 3, // 終点のロータリーに入る分
  firstStopSlackSec: 8, // 出発時の余裕（以降の時刻もこのぶん後ろにずれる。慣れるまでの猶予）
};

// 公開先の URL（シェア文・OGP 用。ローカルで動かしているときもこの URL を使う）
export const SITE_URL = 'https://cadmium2525.github.io/bus-panic/';

// 限界突破ブースト：ゲージ（0〜1）は暴れるほど溜まり、Shift（スマホは🔥ボタン）を押すと、ゲージを使い切るまで自動で全開加速
export const BOOST = {
  start: 0.5, // 運行開始時のゲージ
  drain: 0.3, // 発動中に減る量（1 秒あたり。満タンで約 3.3 秒続く）
  minStart: 0.12, // これ以上あれば使い始められる
  drift: 0.22, // ドリフト中（1 秒あたり）
  prop: 0.035, // 小物を壊した
  car: 0.12, // 車にぶつけた
  nearMiss: 0.08, // 車すれすれを高速で抜けた
  air: 0.3, // 宙に浮いている（1 秒あたり）
  cruise: 0.012, // 時速 60km 以上で走っている（1 秒あたり）
};

// 個性のある乗客
export const SPECIAL = {
  vipTip: [4000, 1500], // VIP のチップ（機嫌 70 以上／40 以上）
  vipComplaint: 2000, // 機嫌 40 未満でクレーム（その他ペナルティ）
  // 荒い運転で VIP の機嫌が下がる量（1 回、または 1 秒あたり）
  vipLoss: { impact: 22, crash: 30, brake: 15, prop: 5, drift: 18, air: 35, boost: 12, near: 8 },
  schoolCount: 16, // 修学旅行の団体の人数
  schoolBonus: 2000, // 団体を定時に送り届けたボーナス
  // スリル好きの「スリル」が溜まる量（最大 5、1 つ ¥1,000）
  thrillGain: { drift: 1, air: 1.5, boost: 0.6, near: 0.7, crash: 0.6 },
  thrillPer: 1000,
  thrillMax: 5,
};

// パトカー：手配度（0〜100）。30 で ★1、60 で ★2、90 で ★3。★1 以上でパトカーが追ってくる
export const POLICE = {
  speedKmh: 75, // これより速く走ると手配度が上がる
  speeding: 4, // 速度超過（1 秒あたり）
  boost: 6, // 限界突破中（1 秒あたり、速度超過に上乗せ）
  crossing: 35, // 踏切無視・跳ね橋の遮断機突破（1 回で ★1 になる）
  noStop: 18, // 踏切で一時停止しなかった（見張りがいなくても、目撃されて手配度が上がる）
  stopFine: 2000, // 見張り・追跡中のパトカーに見られた一時停止違反 1 件の反則金（御用のときにまとめて払う。振り切れば帳消し）
  watchChance: 0.5, // 順路の踏切に見張りのパトカーがいる確率（踏切ごと。警察24時は全部）
  reportChance: 0.3, // 見張りがいなくても、一時停止しなかったのを通報されてパトカーが出動する確率
  crash: 12, // 他の車にぶつけた
  chain: 6, // 玉突き
  prop: 1.5, // 小物を壊した
  nearMiss: 3, // ニアミス
  ram: 35, // パトカーに体当たり
  cool: 4, // 追われていないとき、ゆっくり走っていると下がる（1 秒あたり）
  speed: [0, 17, 19.5, 21.5], // 手配度ごとのパトカーの最高速 (m/s)。★3 でもバスの最高速（約 85km/h）より遅い
  bustDist: 10.5, // 中心どうしがこのくらい近く（車体がほぼくっつく）で、遅く走っていると御用
  bustSec: 1.2,
  bustFine: 3000, // 御用の罰金（★ の数だけ倍）
  escapeDist: 75, // これより離れて
  escapeSec: 4, // この秒数たったら振り切り
  alleySec: 2.5, // 路地に逃げ込んで離れていれば、この秒数で振り切り
  escapeBonus: 1500, // 振り切ったボーナス（★ の数だけ倍）
  ramFine: 3000, // パトカーに体当たり（公務執行妨害）
};

// ドリフト：1 秒あたりの「ドリフト代」（運転技術ボーナス）。1 回のドリフトの上限
export const DRIFT = { perSec: 300, minSec: 0.8, max: 2400 };

// 器物破損の罰金（物体単位で一度だけ計上）
export const PENALTY = {
  cone: { label: 'コーン・植木鉢', amount: 200 },
  sign: { label: '道路標識・看板', amount: 1000 },
  guardrail: { label: 'ガードレール', amount: 2000 },
  car: { label: '他車への衝突', amount: 3000 },
};

// 評価ランク（仮）
export const RANKS = [
  { rank: 'S', min: 80000, comment: '伝説の運転手。乗客は二度と忘れない。' },
  { rank: 'A', min: 64000, comment: '敏腕ドライバー。営業所長も鼻が高い。' },
  { rank: 'B', min: 48000, comment: 'まずまずの運行。始末書は1枚で済んだ。' },
  { rank: 'C', min: 32000, comment: '赤字ギリギリ。乗客の顔が引きつっている。' },
  { rank: 'D', min: -Infinity, comment: '運行停止処分。もう一度教習所へ。' },
];

// 暴走モード（破壊点）のランク
// 入門コース：営業所前 → 銀座商店街 → 市役所前 → 限界小学校前 → 限界駅（約 2 分）
export const INTRO = {
  course: [0, 1, 2, 3, 14],
  timeLimitMarginSec: 80, // 初めての人が道に迷っても終点まで行けるくらい
  ranks: [
    { rank: 'S', min: 21000, comment: '即戦力。明日から本線をお願いします。' },
    { rank: 'A', min: 16000, comment: '筋がいい。研修はもう十分。' },
    { rank: 'B', min: 11000, comment: '合格。でも営業所長は少し心配そう。' },
    { rank: 'C', min: 6000, comment: '補習あり。ブレーキは早めに。' },
    { rank: 'D', min: -Infinity, comment: '研修やり直し。まずは安全運転から。' },
  ],
};

export const RAMPAGE = {
  seconds: 120,
  comboWindow: 2.5, // この秒数以内に次を壊すとコンボ継続（違う種類なら +1、同じ種類なら据え置き）
  // 壊したときの得点（ガードレールは数が多く並んでいるので低め）
  points: { cone: 300, sign: 1200, guardrail: 400, car: 3000, crossing: 1500, train: 5000 },
  ranks: [
    { rank: 'S', min: 100000, comment: '街の再開発を一人でやり遂げた。' },
    { rank: 'A', min: 65000, comment: '保険会社が泣いている。' },
    { rank: 'B', min: 40000, comment: 'なかなかの暴れっぷり。' },
    { rank: 'C', min: 20000, comment: 'まだ理性が残っている。' },
    { rank: 'D', min: -Infinity, comment: 'それは安全運転です。' },
  ],
};

export const BUS = {
  length: 10.5,
  width: 2.5,
  height: 3.1,
  wheelBase: 5.6,
  maxSpeed: 25, // m/s（抵抗とつり合って ≒ 85km/h 前後）
  maxReverse: 3.2, // m/s（≒ 11km/h。行き過ぎた停留所へ戻りやすい速さ）
  accel: 6.2,
  brake: 13,
  reverseAccel: 2.4,
  reverseStop: 3.2, // バック中にペダルを離したときの減速（m/s²）。離せばすぐ止まる
  drag: 0.04,
  rolling: 0.45,
  maxSteer: 0.62, // rad
  grip: 9,
  handbrakeGrip: 0.95, // ドリフト中のグリップ（小さいほど大きく長く滑る）
  boostSpeed: 36, // 限界突破中の最高速 (m/s。抵抗とつり合って ≒ 120km/h)
  boostAccel: 2.1, // 限界突破中の加速の倍率
  collisionRadius: 1.3,
};

// 車の台数は画質によらずほぼ同じ（暴走モードの得点や事故の起きやすさが端末で変わらないように）
export const QUALITY = {
  low: { label: '低', dprCap: 1.25, shadows: false, fogFar: 170, cars: 14, fpsCap: 30, decorDensity: 0.5 },
  mid: { label: '中', dprCap: 1.5, shadows: false, fogFar: 260, cars: 14, fpsCap: 60, decorDensity: 0.8 },
  high: { label: '高', dprCap: 2, shadows: true, fogFar: 380, cars: 18, fpsCap: 0, decorDensity: 1 },
};

export const PHYSICS_DT = 1 / 120;

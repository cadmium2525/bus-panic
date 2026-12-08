// タイトル・遊び方・設定・ポーズ・リザルト画面の制御
import { formatClock, formatYen } from '../game/rules.js';
import { PENALTY, RULES } from '../config.js';
import { loadBest, submitBest, saveSettings } from '../core/storage.js';
import { ACHIEVEMENTS, loadAchievements } from '../game/achievements.js';
import { shareResult, postToX, gameUrl } from './share.js';
import { WEATHERS } from '../world/atmosphere.js';
import { cleanName } from '../game/challenge.js';
import { ROUTE, ROUTES } from '../game/routes.js';

/** 路線を変える（停留所や地形の作り直しが要るので、URL を変えて読み込み直す） */
export function routeUrl(id, extra = {}) {
  const p = new URLSearchParams(location.search);
  for (const k of ['route', 'vs', 'n']) p.delete(k);
  if (id !== 'main') p.set('route', id);
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  const q = p.toString();
  return location.pathname + (q ? '?' + q : '');
}
import { dailyChallenge } from '../game/modes.js';
import { saveClip } from '../core/clips.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['title', 'howto', 'settings', 'pause', 'result', 'achievements'];

export class Screens {
  constructor({ settings, audio }) {
    this.settings = settings;
    this.audio = audio;
    this.current = 'title';
    this.backTo = 'title';
    this.game = null;
    this.handlers = {};
    this._bind();
    this._applyTouchMode();
    this._applyMinimap();
    this.refreshBest();
  }

  attach(game) {
    this.game = game;
  }

  showScreen(name) {
    for (const s of SCREENS) $('screen-' + s).classList.toggle('hidden', s !== name);
    this.current = name;
  }

  _click(id, fn, sound = 'ui_click') {
    const el = $(id);
    if (!el) return;
    el.addEventListener('click', (e) => {
      e.preventDefault();
      // Space（サイドブレーキ）でボタンが再度押されないようにフォーカスを外す
      el.blur();
      this.audio.unlock();
      if (sound) this.audio.play(sound, { volume: 0.7 });
      fn();
    });
  }

  _bind() {
    this._click('btn-start', () => this.game.startRun('normal', { vs: false }), 'ui_ok');
    this._click('btn-intro', () => this.game.startRun('intro', { vs: false }), 'ui_ok');
    this._click('btn-next-main', () => this.game.startRun('normal', { vs: false }), 'ui_ok');
    this._click('btn-daily', () => this.game.startRun('daily', { vs: false }), 'ui_ok');
    this._click('btn-rampage', () => this.game.startRun('rampage', { vs: false }), 'ui_ok');
    // ゴースト対戦
    this._click('btn-vs', () => this.game.challenge && this.game.startRun('normal', { vs: true }), 'ui_ok');
    this._click('btn-vs-post', () => {
      const u = this._vsUrl();
      if (!u) return;
      const r = this.lastResult;
      const text = `限界バス運行！で ${r.total.toLocaleString('ja-JP')}点（ランク${r.rank}）\nこの走りに勝てる？ 同じ条件でゴーストと勝負👻\n#限界バス運行`;
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(u)}`, '_blank', 'noopener');
    });
    this._click('btn-vs-copy', async () => {
      const u = this._vsUrl();
      if (!u) return;
      try {
        await navigator.clipboard.writeText(u);
        $('btn-vs-copy').textContent = 'コピーしました！';
      } catch (_) {
        window.prompt('この URL を送ってください', u);
      }
    });
    $('vs-name').value = this.settings.vsName || '';
    $('vs-name').addEventListener('input', (e) => {
      this.settings.vsName = cleanName(e.target.value);
      saveSettings(this.settings);
    });
    // 名前の入力中にキー操作（スペースでドリフトなど）が効かないように
    $('vs-name').addEventListener('keydown', (e) => e.stopPropagation());
    this._click('btn-achievements', () => {
      this.backTo = 'title';
      this._fillAchievements();
      this.showScreen('achievements');
    });
    this._click('btn-hints-reset', () => {
      this.game.hints.reset();
      $('btn-hints-reset').textContent = 'ヒントを最初から表示します';
    });
    this._click('btn-post-x', () => this.lastResult && postToX(this.lastResult));
    this._click('btn-share', async () => {
      if (!this.lastResult) return;
      const r = await shareResult(this.lastResult, this.game && this.game.snapshot());
      if (r === 'downloaded') $('btn-share').textContent = '画像を保存しました';
      this.audio.play('shutter', { volume: 0.6 });
    });
    this._click('btn-howto', () => {
      this.backTo = 'title';
      this.showScreen('howto');
    });
    this._click('btn-settings', () => {
      this.backTo = 'title';
      this._fillSettings();
      this.showScreen('settings');
    });
    for (const b of document.querySelectorAll('[data-back]')) {
      b.addEventListener('click', (e) => {
        e.preventDefault();
        b.blur();
        this.audio.play('ui_back', { volume: 0.6 });
        this.showScreen(this.backTo);
      });
    }
    this._click('btn-pause', () => this.game.pause());
    this._click('btn-reset', () => this.game.resetBus());
    this._click('btn-resume', () => this.game.resume(), 'ui_ok');
    this._click('btn-retry-pause', () => this.game.startRun(), 'ui_ok');
    this._click('btn-title-pause', () => this.game.toTitle());
    this._click('btn-pause-settings', () => {
      this.backTo = 'pause';
      this._fillSettings();
      this.showScreen('settings');
    });
    this._click('btn-retry', () => this.game.startRun(), 'ui_ok');
    this._click('btn-title', () => this.game.toTitle());
    this._click('btn-minimap', () => this.toggleMinimap());
    this._click('btn-fullscreen', () => this._fullscreen());

    // 設定の変更
    const s = this.settings;
    $('set-volume').addEventListener('input', (e) => {
      s.volume = parseFloat(e.target.value);
      this.audio.setVolume(s.volume);
      saveSettings(s);
    });
    $('set-bgm').addEventListener('input', (e) => {
      s.bgmVolume = parseFloat(e.target.value);
      this.audio.setBgmVolume(s.bgmVolume);
      saveSettings(s);
    });
    $('set-sfx').addEventListener('input', (e) => {
      s.sfxVolume = parseFloat(e.target.value);
      this.audio.setSfxVolume(s.sfxVolume);
      saveSettings(s);
    });
    $('set-sfx').addEventListener('change', () => this.audio.play('coin', { volume: 0.6 }));
    $('set-ghost').addEventListener('change', (e) => {
      s.ghost = e.target.checked;
      saveSettings(s);
    });
    $('set-hints').addEventListener('change', (e) => {
      s.hints = e.target.checked;
      saveSettings(s);
    });
    $('set-quality').addEventListener('change', (e) => {
      s.quality = e.target.value;
      saveSettings(s);
      this.game && this.game.applyQuality(s.quality);
    });
    $('set-announce').addEventListener('change', (e) => {
      s.announce = e.target.checked;
      this.audio.announce = s.announce;
      saveSettings(s);
    });
    $('set-touch').addEventListener('change', (e) => {
      s.touch = e.target.value;
      saveSettings(s);
      this._applyTouchMode();
    });
    $('set-clips').addEventListener('change', (e) => {
      s.clips = e.target.value;
      saveSettings(s);
    });
    $('set-minimap').addEventListener('change', (e) => {
      s.minimap = e.target.checked;
      saveSettings(s);
      this._applyMinimap();
    });
    const fsSupported = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
    if (!fsSupported) $('btn-fullscreen').classList.add('hidden');
  }

  _fillSettings() {
    const s = this.settings;
    $('set-volume').value = s.volume;
    $('set-bgm').value = s.bgmVolume;
    $('set-sfx').value = s.sfxVolume;
    $('set-ghost').checked = s.ghost !== false;
    $('set-hints').checked = s.hints !== false;
    $('set-quality').value = s.quality;
    $('set-announce').checked = !!s.announce;
    $('set-touch').value = s.touch;
    $('set-minimap').checked = !!s.minimap;
    $('set-clips').value = s.clips || 'auto';
  }

  /** 結果画面のハイライト動画（運行の終わりに録画が切り出されたら呼ばれる） */
  showClips(clips) {
    const box = $('res-clips');
    const list = $('clips-list');
    for (const u of this._clipUrls || []) URL.revokeObjectURL(u);
    this._clipUrls = [];
    list.textContent = '';
    if (!clips || !clips.length) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    const c0 = clips[0];
    $('clips-note').textContent = c0.xReady
      ? c0.withAudio
        ? '保存して X にそのまま貼れます'
        : '保存して X にそのまま貼れます（この端末では X 向けの音声で録れないため音なし）'
      : '保存できます（WebM 形式。X に貼るには MP4 への変換が必要です）';
    clips.forEach((c, k) => {
      const url = URL.createObjectURL(c.blob);
      this._clipUrls.push(url);
      const fig = document.createElement('figure');
      fig.className = 'clip';
      const v = document.createElement('video');
      v.src = url;
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.autoplay = true;
      v.setAttribute('playsinline', '');
      // 表紙は見せ場の瞬間
      if (c.poster) {
        try {
          v.poster = c.poster.toDataURL('image/jpeg', 0.8);
        } catch (_) {
          /* 表紙なし */
        }
      }
      v.addEventListener('click', () => {
        v.muted = !v.muted;
        if (v.paused) v.play();
      });
      const cap = document.createElement('figcaption');
      cap.textContent = c.label;
      const btn = document.createElement('button');
      btn.className = 'btn small';
      btn.textContent = '保存';
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        btn.blur();
        const r = await saveClip(c, `genkai-bus-${k + 1}`);
        if (r === 'downloaded') btn.textContent = '保存しました';
      });
      fig.append(v, cap, btn);
      list.appendChild(fig);
    });
  }

  _fullscreen() {
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      return;
    }
    Promise.resolve(req.call(el))
      .then(() => {
        // 対応端末のみ横向きに固定（失敗しても無視）
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
      })
      .catch(() => {});
  }

  /** タッチ操作のボタンを出しているか */
  touchOn() {
    return !document.body.classList.contains('no-touch');
  }

  _applyTouchMode() {
    const mode = this.settings.touch;
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const on = mode === 'on' || (mode === 'auto' && (coarse || 'ontouchstart' in window));
    $('touch').classList.toggle('off', !on);
    document.body.classList.toggle('no-touch', !on);
  }

  _applyMinimap() {
    $('minimap-wrap').classList.toggle('collapsed', !this.settings.minimap);
  }

  toggleMinimap() {
    this.settings.minimap = !this.settings.minimap;
    saveSettings(this.settings);
    this._applyMinimap();
  }

  minimapVisible() {
    return !!this.settings.minimap;
  }

  _fillRoutes() {
    const row = $('route-row');
    if (!row || row.childElementCount) return;
    for (const r of Object.values(ROUTES)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = r.id === ROUTE.id ? 'on' : '';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', r.id === ROUTE.id ? 'true' : 'false');
      b.innerHTML = `${r.icon} ${r.short}<small>${r.desc.replace(/（.*）/, '')}</small>`;
      b.addEventListener('click', (e) => {
        e.preventDefault();
        if (r.id === ROUTE.id) return;
        this.audio.play('ui_ok', { volume: 0.7 });
        location.href = routeUrl(r.id);
      });
      row.appendChild(b);
    }
  }

  refreshBest() {
    this._fillRoutes();
    const main = ROUTE.id === 'main';
    const nStops = ROUTE.stops.length;
    $('start-desc').textContent = `${ROUTE.name}（停留所 ${nStops} か所・${ROUTE.desc.match(/約 \d+ 分/) || ''}）`;
    // 入門コースと日替わりは本線だけ
    $('btn-intro').classList.toggle('hidden', !main);
    $('btn-daily').classList.toggle('hidden', !main);
    const b = loadBest(main ? 'normal' : `normal:${ROUTE.id}`);
    $('title-best').textContent = b ? `${main ? '' : ROUTE.name + 'の'}自己ベスト ${b.total.toLocaleString('ja-JP')}点（ランク${b.rank}）` : '';
    const d = dailyChallenge();
    const db = loadBest('daily', d.key);
    $('daily-desc').textContent = d.picks.map((p) => `${p.icon}${p.name}`).join('＋') + (db ? `／今日のベスト ${db.total.toLocaleString('ja-JP')}` : '');
    $('btn-daily').title = d.picks.map((p) => `${p.name}：${p.desc}`).join('\n');
    const ib = loadBest('intro');
    $('intro-desc').textContent = ib ? `停留所 5 か所・約 2 分／ベスト ${ib.total.toLocaleString('ja-JP')}点（${ib.rank}）` : '停留所 5 か所・約 2 分';
    // 一度走りきったら目立たせない
    $('btn-intro').classList.toggle('done', !!loadAchievements().intro);
    $('btn-intro').firstChild.textContent = loadAchievements().intro ? '🔰 入門コース' : '🔰 はじめての方は 入門コース';
    const rb = loadBest('rampage');
    $('rampage-desc').textContent = rb ? `ベスト ${rb.total.toLocaleString('ja-JP')}点` : '2分間ひたすら壊す';
    const got = Object.keys(loadAchievements()).length;
    $('ach-count').textContent = `${got}/${ACHIEVEMENTS.length}`;
    if ($('ach-total')) $('ach-total').textContent = String(ACHIEVEMENTS.length);
  }

  _fillAchievements() {
    const got = loadAchievements();
    $('ach-summary').textContent = `${Object.keys(got).length} / ${ACHIEVEMENTS.length}`;
    $('ach-list').innerHTML = ACHIEVEMENTS.map((a) => {
      const ok = !!got[a.id];
      return `<li class="${ok ? '' : 'locked'}"><span class="ic">${ok ? a.icon : '🔒'}</span><span><b>${a.name}</b><small>${a.desc}</small></span></li>`;
    }).join('');
  }

  /** 挑戦状の URL（名前つき） */
  _vsUrl() {
    const code = this.game && this.game.lastVsCode;
    if (!code) return null;
    const name = cleanName($('vs-name').value);
    return `${gameUrl()}?${ROUTE.id !== 'main' ? `route=${ROUTE.id}&` : ''}vs=${code}${name ? '&n=' + encodeURIComponent(name) : ''}`;
  }

  /** 挑戦状の準備ができたら「挑戦状を出す」を見せる */
  vsReady(on) {
    $('vs-make').classList.toggle('hidden', !on);
    $('btn-vs-copy').textContent = 'URL をコピー';
  }

  /** タイトルに届いた挑戦状を出す */
  showChallenge(ch) {
    const card = $('vs-card');
    if (!ch) return card.classList.add('hidden');
    card.classList.remove('hidden');
    if (ch.error) {
      $('vs-body').textContent = ch.error;
      $('btn-vs').classList.add('hidden');
      return;
    }
    const w = WEATHERS[ch.w] || WEATHERS.day;
    const mode = ch.m === 'daily' ? `日替わり ${String(ch.d || '').slice(5).replace('-', '/')}` : (ROUTES[ch.r] || ROUTES.main).name;
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    $('vs-body').innerHTML = `<b>${esc(ch.n)}</b> さん　${Number(ch.sc).toLocaleString('ja-JP')}点（ランク${esc(ch.rk)}）<br>${mode}・${w.icon}${w.label}`;
  }

  showResult(r) {
    this.lastResult = r;
    // 挑戦状の URL は結果画面より先にできていることもある
    this.vsReady(!!(this.game && this.game.lastVsCode));
    const vsEl = $('res-vs');
    if (r.vs) {
      vsEl.classList.remove('hidden');
      vsEl.classList.toggle('win', r.vs.win);
      const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
      vsEl.innerHTML = `${r.vs.win ? '🏆 勝利！' : '😣 負け…'} VS ${esc(r.vs.name)}<small>相手 ${r.vs.score.toLocaleString('ja-JP')}点（ランク${esc(r.vs.rank)}）　差 ${r.vs.diff >= 0 ? '+' : ''}${r.vs.diff.toLocaleString('ja-JP')}点</small>`;
    } else vsEl.classList.add('hidden');
    this.showClips(this.game && this.game.lastClips);
    $('btn-share').textContent = '結果を画像でシェア';
    const day = r.daily ? r.daily.key : null;
    const hadBest = !!loadBest(r.bestKey || r.mode, day);
    const isNew = submitBest({ total: r.total, rank: r.rank, stopsServed: r.stopsServed, damage: r.damage }, r.bestKey || r.mode, day);
    const best = loadBest(r.bestKey || r.mode, day);
    const rampage = r.mode === 'rampage';
    const rankEl = $('res-rank');
    rankEl.textContent = r.rank;
    rankEl.className = 'rank hide r-' + r.rank;
    // ドラムロール → スコアのカウントアップ → ランク発表
    const a = this.audio;
    a.play('drumroll', { volume: 0.8 });
    const totalEl = $('res-total');
    const t0 = performance.now(), dur = 1300;
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      totalEl.textContent = Math.round(r.total * (1 - Math.pow(1 - k, 3))).toLocaleString('ja-JP');
      if (k < 1 && this.current === 'result') requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    clearTimeout(this._revealT);
    this._revealT = setTimeout(() => {
      if (this.current !== 'result') return;
      rankEl.className = 'rank reveal r-' + r.rank;
      if (r.rank === 'S') {
        a.play('rank_s');
        a.play('applause', { volume: 0.7, delay: 0.3 });
      } else if (r.rank === 'A') {
        a.play('rank');
        a.play('applause', { volume: 0.5, delay: 0.3 });
      } else a.play('rank', { volume: r.rank === 'D' ? 0.6 : 0.85 });
      if (isNew) a.play('record', { delay: 0.9 });
      setTimeout(() => this.current === 'result' && a.playBgm('result', { fade: 1.5 }), 1600);
    }, dur + 150);
    const unl = $('res-unlocked');
    if (r.unlocked && r.unlocked.length) {
      unl.innerHTML = '🏆 実績解除：' + r.unlocked.map((x) => `${x.icon} ${x.name}`).join('　');
      unl.classList.remove('hidden');
    } else unl.classList.add('hidden');
    let title = r.reason === 'clear' ? (r.allStopsBonus ? '全停留所制覇！ 終点到着' : '終点到着（一部通過）') : '時間切れ… 途中終了';
    if (rampage) title = '暴走モード 終了';
    else if (r.mode === 'intro') title = `入門コース｜${r.reason === 'clear' ? '終点到着！' : '時間切れ…'}`;
    else if (r.daily) title = `日替わり ${r.daily.key.slice(5).replace('-', '/')}｜${title}`;
    else if (r.routeName) title = `${r.routeName}｜${title}`;
    // 入門コースのあとは本線へ案内する
    const nextMain = $('btn-next-main');
    if (nextMain) nextMain.classList.toggle('hidden', r.mode !== 'intro');
    $('btn-retry').classList.toggle('primary', r.mode !== 'intro');
    $('res-title').textContent = title;
    $('res-total').previousElementSibling.textContent = rampage ? '破壊点' : '総合スコア';
    $('btn-retry').textContent = rampage ? 'もう一度暴れる' : r.vs ? `${r.vs.name} にもう一度挑む` : r.daily ? '日替わりにもう一度挑む' : r.mode === 'intro' ? '入門コースをもう一度' : 'もう一度運行する';
    $('res-comment').textContent = r.comment;
    totalEl.textContent = '0';
    const bestEl = $('res-best');
    // はじめての記録は「更新」ではなく「初記録」（マイナス点でも更新扱いになって見えないように）
    bestEl.textContent = isNew ? (hadBest ? '★ 自己ベスト更新！' : '初記録') : best ? `自己ベスト ${best.total.toLocaleString('ja-JP')}点` : '';
    bestEl.classList.toggle('new', isNew);

    const row = (label, v, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${v}</td></tr>`;
    const c = r.counts, d = r.damageByKind;
    $('res-stops').closest('details').classList.toggle('hidden', rampage);
    if (rampage) {
      const rp = r.rampage;
      $('res-breakdown').innerHTML =
        '<caption>暴走の記録</caption>' +
        row('壊した数', `${rp.destroyed}個`, 'plus') +
        row('最大コンボ', `${rp.maxChain}連続`, 'plus') +
        row('最高速度', `${r.maxSpeedKmh}km/h`, 'plus') +
        (rp.escapes ? row('パトカー振り切り', `${rp.escapes}回（ボーナス込み）`, 'plus') : '') +
        (rp.busted ? row('パトカーに御用', `${rp.busted}回（コンボ切れ・減点込み）`, 'minus') : '') +
        row('破壊点', `${r.total.toLocaleString('ja-JP')}点`, 'total');
      const crow = (label, n) => `<tr><td>${label}</td><td>${n}</td><td></td></tr>`;
      $('res-damage').innerHTML =
        '<caption>壊したもの</caption>' +
        crow(PENALTY.cone.label, `${c.cone}個`) +
        crow(PENALTY.sign.label, `${c.sign}個`) +
        crow(PENALTY.guardrail.label, `${c.guardrail}本`) +
        crow(PENALTY.car.label, `${c.car}台`);
      this.refreshBest();
      this.showScreen('result');
      return;
    }
    $('res-breakdown').innerHTML =
      '<caption>スコア内訳</caption>' +
      row('運賃収入', '+' + formatYen(r.fare), 'plus') +
      row(`定時ボーナス（最大 ${r.maxCombo} コンボ）`, '+' + formatYen(r.onTimeBonus), 'plus') +
      row(`運転技術（ピタッ！${r.pita.perfect}回${r.driftCount ? `・ドリフト${r.driftCount}回` : ''}${r.tougeDrift ? `（峠 ¥${r.tougeDrift.toLocaleString()}）` : ''}${r.jumps ? `・ジャンプ${r.jumps}回` : ''}${r.rival.wins + r.rival.losses ? `・ライバル${r.rival.wins}勝` : ''}）`, '+' + formatYen(r.skillBonus), 'plus') +
      row(`巻きボーナス（速く走った区間 ${r.makiLegs || 0}）`, '+' + formatYen(r.makiBonus || 0), 'plus') +
      (r.hurry.total || (r.specials && r.specials.length) ? row(`チップ（急ぎ客 ${r.hurry.done}/${r.hurry.total}・VIP・団体・スリル好き）`, '+' + formatYen(r.tips), 'plus') : '') +
      row('全停留所制覇ボーナス', r.allStopsBonus ? '+' + formatYen(r.allStopsBonus) : '¥0', 'plus') +
      row('器物破損罰金', formatYen(-r.damage), 'minus') +
      row('その他ペナルティ', formatYen(-r.other), 'minus') +
      row('合計', `${r.total.toLocaleString('ja-JP')}点`, 'total');

    const drow = (label, n, amount) => `<tr><td>${label}</td><td>${n}個</td><td class="minus">${formatYen(-amount)}</td></tr>`;
    $('res-damage').innerHTML =
      '<caption>破損・事故</caption>' +
      drow(PENALTY.cone.label, c.cone, d.cone) +
      drow(PENALTY.sign.label, c.sign, d.sign) +
      drow(PENALTY.guardrail.label, c.guardrail, d.guardrail) +
      drow(PENALTY.car.label, c.car, d.car) +
      `<tr><td>激突で乗客転倒</td><td>${c.impact}回</td><td class="minus">${formatYen(-c.impact * 500)}</td></tr>` +
      `<tr><td>路面へ復帰</td><td>${c.reset}回</td><td class="minus">${formatYen(-c.reset * 1000)}</td></tr>` +
      `<tr><td>急ブレーキ</td><td>${c.brake || 0}回</td><td class="minus">${formatYen(-(c.brake || 0) * 300)}</td></tr>` +
      `<tr><td>踏切無視</td><td>${c.crossing || 0}回</td><td class="minus">${formatYen(-(r.crossingFine || 0))}</td></tr>` +
      (r.crossOk || r.crossSkips
        ? `<tr><td>踏切の一時停止（ヨシ ${r.crossOk || 0}回）</td><td>違反 ${r.crossSkips || 0}回</td><td class="minus">${formatYen(-(r.crossStopFine || 0))}</td></tr>`
        : '') +
      (c.vip ? `<tr><td>VIP からクレーム</td><td>${c.vip}回</td><td class="minus">${formatYen(-(r.vipFine || 0))}</td></tr>` : '') +
      (c.police ? `<tr><td>パトカーに御用</td><td>${c.police}回</td><td class="minus">${formatYen(-(r.policeFine || 0))}</td></tr>` : '') +
      (c.splash ? `<tr><td>川へ転落</td><td>${c.splash}回</td><td class="minus">${formatYen(-(r.splashFine || 0))}</td></tr>` : '') +
      (c.train ? `<tr><td>電車と接触事故</td><td>${c.train}回</td><td class="minus">${formatYen(-c.train * RULES.trainCrashPenalty)}</td></tr>` : '');

    const PITA = { perfect: 'ピタッ！', great: 'ナイス', good: 'まあまあ', miss: '—' };
    let html = '<tr><th>#</th><th>停留所</th><th>定刻</th><th>到着</th><th>遅延</th><th>停車</th><th>乗車</th></tr>';
    r.stops.forEach((s, i) => {
      const skipped = s.status !== 'done';
      const d = s.delay == null ? null : Math.round(s.delay);
      const delay = d == null ? '—' : s.onTime ? `定時(${d > 0 ? '+' : ''}${d}秒)` : `+${d}秒`;
      const cls = d == null ? '' : s.onTime ? 'ok' : 'late';
      const extra = [s.lost ? `${s.lost}人帰宅` : '', s.stolen ? `${s.stolen}人横取り` : ''].filter(Boolean).join('・');
      const board = s.terminal ? '降車' : skipped ? (s.status === 'skipped' ? '通過' : '未到着') : `${s.board}人${extra ? `（${extra}）` : ''}`;
      const pita = s.pita ? PITA[s.pita] : '—';
      html += `<tr class="${skipped ? 'skipped' : ''}"><td>${i + 1}</td><td>${s.name}</td><td>${formatClock(s.scheduled)}</td><td>${s.arrival != null ? formatClock(s.arrival) : '—'}</td><td class="${cls}">${delay}</td><td class="${s.pita === 'perfect' ? 'ok' : ''}">${pita}</td><td>${board}</td></tr>`;
    });
    $('res-stops').innerHTML = html;
    this.refreshBest();
    this.showScreen('result');
  }
}

/**
 * Web Metronome - main.js
 * Web Audio API を使った精度の高いメトロノーム。
 * lookahead スケジューラーパターンで音ズレを最小化し、
 * 拍子（変則拍子のグルーピング含む）・拍ごとのアクセント・細分化（裏拍 / 3連 / 16分など）に対応。
 */

'use strict';

// =============================================
// 定数
// =============================================
// 範囲の値（BPM・拍数・分母）は presets-core.js の 1 か所に置き、ここでは読むだけ（登録した設定の正規化と同じ数を使う）
const { BPM_MIN, BPM_MAX, BEATS_MIN, BEATS_MAX, NOTE_UNITS } = SettingsPresets;

// スケジューラー設定
const LOOKAHEAD_MS   = 25;    // スケジューラー呼び出し間隔 (ms)
const SCHEDULE_AHEAD = 0.1;   // 先読み時間 (秒)

// タップテンポ用
const TAP_MAX      = 8;       // 保持するタップ履歴の最大数
const TAP_RESET_MS = 2000;    // この間隔以上あいたらリセット (ms)

// 保存キー
const STORAGE_KEY    = 'metronome-settings';
const LEGACY_BPM_KEY = 'bpm'; // 旧バージョン（BPM のみ保存）からの移行用
const PRESETS_KEY    = SettingsPresets.PRESETS_KEY; // 曲ごとに登録した設定（presets-core.js）。STORAGE_KEY とは別の鍵

// テンポアップの図（renderTrainerChart）。座標は viewBox の単位。印（button）の当たり 44 px が箱からはみ出さない余白を右・上下に取る
const TC = { W: 640, H: 320, L: 76, R: 52, T: 48, B: 56 };
const TARGET_BIG_STEP = 10;   // Shift と ↑ ↓ で動かす、目標 BPM の歩幅の数
const SVGNS = 'http://www.w3.org/2000/svg';

/** アクセントの段階。拍ドットをタップすると 強 → 中 → 弱 → 休 → 強 … と切り替わる */
const LEVEL_LABELS = ['休符', '弱', '中', '強'];

/**
 * 細分化パターン。pattern の各要素が 1 拍を等分した位置で、1 なら鳴らす。
 * offbeat は表拍を鳴らさず、裏拍にその拍のアクセントを載せる（裏拍練習用）。
 */
const SUBDIVISIONS = {
  quarter:   { pattern: [1] },
  eighth:    { pattern: [1, 1] },
  triplet:   { pattern: [1, 1, 1] },
  sixteenth: { pattern: [1, 1, 1, 1] },
  shuffle:   { pattern: [1, 0, 1] },
  offbeat:   { pattern: [0, 1], offbeat: true },
};

/** 拍子プリセット（groups はアクセントのまとまり。空なら 1 拍目のみ強拍） */
const PRESETS = [
  { beats: 4,  unit: 4, groups: '' },
  { beats: 3,  unit: 4, groups: '' },
  { beats: 2,  unit: 4, groups: '' },
  { beats: 5,  unit: 4, groups: '3+2' },
  { beats: 6,  unit: 8, groups: '3+3' },
  { beats: 9,  unit: 8, groups: '3+3+3' },
  { beats: 12, unit: 8, groups: '3+3+3+3' },
  { beats: 5,  unit: 8, groups: '2+3' },
  { beats: 5,  unit: 8, groups: '3+2' },
  { beats: 7,  unit: 8, groups: '2+2+3' },
  { beats: 7,  unit: 8, groups: '3+2+2' },
  { beats: 7,  unit: 8, groups: '2+3+2' },
  { beats: 8,  unit: 8, groups: '3+3+2' },
  { beats: 9,  unit: 8, groups: '2+2+2+3' },
  { beats: 11, unit: 8, groups: '3+3+3+2' },
];

/** テンポ表示（上限未満ならその名前） */
const TEMPO_MARKINGS = [
  [40, 'Grave'], [60, 'Largo'], [66, 'Larghetto'], [76, 'Adagio'],
  [108, 'Andante'], [120, 'Moderato'], [156, 'Allegro'], [176, 'Vivace'],
  [200, 'Presto'], [Infinity, 'Prestissimo'],
];

// 音色: アクセント段階ごとの音量・ピッチ倍率（sub は細分化の音）
const LEVEL_GAIN  = { 3: 1.0, 2: 0.8, 1: 0.6, sub: 0.45 };
const LEVEL_PITCH = { 3: 2.0, 2: 1.5, 1: 1.0, sub: 0.75 };
const SOUNDS = ['beep', 'wood', 'hihat'];

const DEFAULTS = {
  bpm: 120,
  beats: 4,
  unit: 4,
  groups: '',
  accents: null,           // null なら beats / groups から自動生成
  subdivision: 'quarter',
  sound: 'beep',
  volume: 0.8,
  subVolume: 0.5,
  trainer: { enabled: false, everyBars: 4, step: 2, target: 160 },
  gap:     { enabled: false, playBars: 3, muteBars: 1 },
  wakeLock: true,          // 再生中は画面を消さない
};

// =============================================
// DOM 要素
// =============================================
const $ = (id) => document.getElementById(id);

const bpmDisplay      = $('bpmDisplay');
const tempoName       = $('tempoName');
const beatDots        = $('beatDots');
const meterLabel      = $('meterLabel');
const bpmSlider       = $('bpmSlider');
const bpmInput        = $('bpmInput');
const btnMinus        = $('btnMinus');
const btnPlus         = $('btnPlus');
const btnPlay         = $('btnPlay');
const btnTap          = $('btnTap');
const presetSelect    = $('presetSelect');
const beatsValue      = $('beatsValue');
const btnBeatsMinus   = $('btnBeatsMinus');
const btnBeatsPlus    = $('btnBeatsPlus');
const unitSelect      = $('unitSelect');
const groupsInput     = $('groupsInput');
const groupsHint      = $('groupsHint');
const btnResetAccents = $('btnResetAccents');
const soundSelect     = $('soundSelect');
const volumeSlider    = $('volumeSlider');
const subVolumeSlider = $('subVolumeSlider');
const trainerEnabled  = $('trainerEnabled');
const trainerEvery    = $('trainerEvery');
const trainerStep     = $('trainerStep');
const trainerTarget   = $('trainerTarget');
const trainerChart    = $('trainerChart');
const trainerSvg      = trainerChart.querySelector('svg');
const trainerMark     = trainerChart.querySelector('.trainer-mark');
const gapEnabled      = $('gapEnabled');
const gapPlay         = $('gapPlay');
const gapMute         = $('gapMute');
const subdivisionRadios = document.querySelectorAll('input[name="subdivision"]');
const metronomeSection = $('metronomeSection');
const wakeLockSetting  = $('wakeLockSetting');
const wakeLockToggle   = $('wakeLockToggle');
const installSetting   = $('installSetting');
const btnInstall       = $('btnInstall');
const btnSave          = $('btnSave');
const savedList        = $('savedList');
const practiceToday    = $('practiceToday');
const practiceWeek     = $('practiceWeek');
const practiceTotal    = $('practiceTotal');
const practiceLog      = $('practiceLog');
const practiceChart    = $('practiceChart');
const practiceAxis     = $('practiceAxis');
const practiceScroll   = $('practiceScroll');
const practicePlot     = $('practicePlot');
const practiceRows     = $('practiceRows');
const practiceAll      = $('practiceAll');
const practiceDays     = $('practiceDays');
const practiceTempos   = $('practiceTempos');
const practiceMinutes  = $('practiceMinutes');
const btnPracticeCsv   = $('btnPracticeCsv');

// =============================================
// 状態変数
// =============================================
const settings = loadSettings();
let savedPresets = loadSavedPresets();   // 登録した設定の一覧（presets-core.js の形）

let audioCtx     = null;   // AudioContext（初回再生時に生成）
let noiseBuffer  = null;   // ウッドブロック / ハイハット用のホワイトノイズ
let runGain      = null;   // 再生ごとの出力ゲイン（停止時に切り離して残響を即カット）
let isPlaying    = false;
let nextNoteTime = 0;      // 次の刻みをスケジュールする AudioContext 時刻
let beatIndex    = 0;      // 小節内の拍位置
let subIndex     = 0;      // 拍内の細分化位置
let barCount     = 0;      // 再生開始からの小節数
let visualQueue  = [];     // 描画待ちの拍 { time, beat, level, silent, bar }
let shownBar     = 0;      // 画面が今 出している小節（1 から。止まっている時は 0）
let playStartBpm = null;   // 再生を始めた時の BPM（再生中の図の階段はここから。止まっている時は今の BPM から）
let chartDirty   = false;  // 再生中に図の描き直しを、次の画面の更新（draw）へ回す印
let chartHold    = null;   // 図の印にフォーカスが在る間と引いている間の軸の端（TrainerCore.chartAxis の返り）
let chartDrag    = null;   // 引いている指 { id }
let chartLast    = null;   // 最後に描いた軸（印を引く時の縦の端）
let rafId        = null;
let flashTimeout = null;
let tapTimes     = [];
let wakeLock     = null;   // 画面スリープ防止のロック
let practiceRun   = null;  // 鳴らしている間の、まだ保存していない分（practice-core.js の newRun）
let practiceShown = 0;     // 今日・今週・合計を最後に書いた時刻 (ms)
let practiceSaved = 0;     // 鳴らしている間に最後に保存した時刻 (ms)
let installPrompt = null;  // ホーム画面への追加（beforeinstallprompt）

const ticker = createTicker(scheduler);

// =============================================
// ユーティリティ
// =============================================

/** 値を整数に丸めて min〜max にクランプ */
function clamp(value, min, max) {
  return Math.min(Math.max(Math.round(value), min), max);
}

function toInt(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

// =============================================
// 設定の保存 / 復元
// =============================================

function loadSettings() {
  const s = JSON.parse(JSON.stringify(DEFAULTS));
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      // 写すのは今の設定のキーだけ（消した設定〈テーマなど〉が保存に残っていても読まない・書き戻さない）
      for (const k of Object.keys(DEFAULTS)) if (k in saved) s[k] = saved[k];
      s.trainer = { ...DEFAULTS.trainer, ...saved.trainer };
      s.gap     = { ...DEFAULTS.gap, ...saved.gap };
    } else {
      s.bpm = toInt(localStorage.getItem(LEGACY_BPM_KEY), s.bpm);
    }
  } catch {
    // localStorage が使えない環境（プライベートモード等）では既定値で動かす
  }

  s.bpm         = clamp(toInt(s.bpm, DEFAULTS.bpm), BPM_MIN, BPM_MAX);
  s.beats       = clamp(toInt(s.beats, DEFAULTS.beats), BEATS_MIN, BEATS_MAX);
  s.unit        = NOTE_UNITS.includes(s.unit) ? s.unit : DEFAULTS.unit;
  s.groups      = normalizeGroups(s.groups, s.beats) ?? '';
  s.subdivision = s.subdivision in SUBDIVISIONS ? s.subdivision : DEFAULTS.subdivision;
  s.sound       = SOUNDS.includes(s.sound) ? s.sound : DEFAULTS.sound;
  s.volume      = Math.min(Math.max(Number(s.volume) || 0, 0), 1);
  s.subVolume   = Math.min(Math.max(Number(s.subVolume) || 0, 0), 1);
  const validAccents = Array.isArray(s.accents) && s.accents.length === s.beats
    && s.accents.every((v) => Number.isInteger(v) && v >= 0 && v <= 3);
  if (!validAccents) s.accents = buildAccents(s.beats, s.groups);

  s.trainer.enabled   = !!s.trainer.enabled;
  s.trainer.everyBars = clamp(toInt(s.trainer.everyBars, 4), 1, 64);
  s.trainer.step      = clamp(toInt(s.trainer.step, 2), 1, 50);
  s.trainer.target    = clamp(toInt(s.trainer.target, 160), BPM_MIN, BPM_MAX);
  s.gap.enabled       = !!s.gap.enabled;
  s.gap.playBars      = clamp(toInt(s.gap.playBars, 3), 1, 64);
  s.gap.muteBars      = clamp(toInt(s.gap.muteBars, 1), 1, 64);
  s.wakeLock = s.wakeLock !== false;
  return s;
}

let saveTimer = null;

/** スライダー操作中の書き込み過多を避けるため少し遅延して保存 */
function saveSettings() {
  markCurrentSaved();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // 保存できなくても動作には影響しない
    }
  }, 200);
}

// =============================================
// 曲ごとの設定の登録
// =============================================

function loadSavedPresets() {
  try {
    return SettingsPresets.normalizeList(JSON.parse(localStorage.getItem(PRESETS_KEY) || 'null'));
  } catch {
    return [];
  }
}

function persistSavedPresets() {
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(savedPresets));
  } catch {
    // 保存できなくても動作には影響しない
  }
}

/** 登録した設定に切り替える。BPM・拍子の切り替えと同じ道（setMeter・applyBPM）を通すので、再生中も次の刻みから反映される */
function applySavedPreset(p) {
  setMeter(p.beats, p.unit, p.groups);
  if (p.accents) {
    settings.accents = p.accents.slice();
    renderBeatDots();
  }
  settings.subdivision = p.subdivision;
  for (const radio of subdivisionRadios) radio.checked = radio.value === p.subdivision;
  applyBPM(p.bpm);
}

/** 今の設定と同じ行に aria-current を付ける */
function markCurrentSaved() {
  const cur = SettingsPresets.normalizeEntry(SettingsPresets.pickCurrent(settings));
  savedPresets.forEach((p, i) => {
    const row = savedList.children[i];
    if (!row) return;
    const same = !!cur && SettingsPresets.sameSettings(p, cur);
    row.firstElementChild.classList.toggle('current', same);
    if (same) row.firstElementChild.setAttribute('aria-current', 'true');
    else row.firstElementChild.removeAttribute('aria-current');
  });
}

function renderSavedPresets() {
  const rows = savedPresets.map((p, i) => {
    const li = document.createElement('li');
    li.className = 'saved-row';
    const recall = document.createElement('button');
    recall.type = 'button';
    recall.className = 'btn saved-recall';
    recall.dataset.index = i;
    recall.textContent = p.name;
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'btn saved-icon';
    edit.dataset.act = 'rename';
    edit.dataset.index = i;
    edit.textContent = '✎';
    edit.setAttribute('aria-label', `${p.name} の名前を変える`);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn saved-icon';
    del.dataset.act = 'remove';
    del.dataset.index = i;
    del.textContent = '×';
    del.setAttribute('aria-label', `${p.name} を消す`);
    li.append(recall, edit, del);
    return li;
  });
  savedList.replaceChildren(...rows);
  btnSave.disabled = savedPresets.length >= SettingsPresets.MAX_PRESETS;
  markCurrentSaved();
}

function flashSavedRow(index) {
  const row = savedList.children[index];
  if (!row) return;
  row.classList.add('flash');
  setTimeout(() => row.classList.remove('flash'), 600);
}

function handleSaveClick() {
  const r = SettingsPresets.addPreset(savedPresets, SettingsPresets.pickCurrent(settings));
  if (r.status === 'added') {
    savedPresets = r.list;
    persistSavedPresets();
    renderSavedPresets();
  } else if (r.status === 'duplicate') {
    flashSavedRow(r.index);   // 同じ設定は足さず、あるほうの行を光らせる
  }
}

function handleSavedListClick(e) {
  const btn = e.target.closest('button');
  if (!btn || !savedList.contains(btn)) return;
  const i = Number(btn.dataset.index);
  if (!savedPresets[i]) return;
  if (btn.dataset.act === 'remove') {
    savedPresets = SettingsPresets.removePreset(savedPresets, i);
    persistSavedPresets();
    renderSavedPresets();
  } else if (btn.dataset.act === 'rename') {
    const name = window.prompt('名前', savedPresets[i].name);
    if (name === null) return;
    savedPresets = SettingsPresets.renamePreset(savedPresets, i, name);
    persistSavedPresets();
    renderSavedPresets();
  } else {
    applySavedPreset(savedPresets[i]);
  }
}

// =============================================
// 練習記録（数え方の決まりは practice-core.js の頭）
// =============================================
const PRACTICE_SAVE_MS = 60000;      // 鳴らしている間の保存の間隔（閉じ方によらず、失うのは最後の 1 分まで）
const PC = { L: 40, R: 38, T: 22, TEMPO: 112, GAP: 26, TIME: 56, B: 24, SPAN: 30, MAX_DAYS: 730 };   // 図の寸法（px）。1 画面に SPAN 日、それより前は横に送る

function loadPractice() {
  try {
    return PracticeLog.normalize(JSON.parse(localStorage.getItem(PracticeLog.LOG_KEY) || 'null'));
  } catch {
    return {};
  }
}

/** 前に数えた時から今までに鳴った分を足す。scheduler が次の予定を入れる前に呼ぶ（途切れた分を、予定の時刻で見分ける） */
function countPractice() {
  if (!practiceRun) return;
  PracticeLog.tick(practiceRun, {
    now: audioCtx.currentTime, due: nextNoteTime, day: PracticeLog.dayKey(new Date()), bpm: settings.bpm, audible: settings.volume > 0,
  });
}

/** 鳴らした分を保存する。保存値はそのつど読み直して足す（別のタブが足した分を消さない）。書けなければ次の機会まで持っておく */
function savePractice() {
  if (!practiceRun) return;
  practiceSaved = Date.now();
  const merged = PracticeLog.merge(loadPractice(), practiceRun);
  try {
    localStorage.setItem(PracticeLog.LOG_KEY, JSON.stringify(merged));
    PracticeLog.settle(practiceRun);
  } catch {
    // 保存できなくても動作には影響しない
  }
}

function practiceList() {
  return PracticeLog.rows(PracticeLog.merge(loadPractice(), practiceRun));
}

function renderPracticeTotals(list) {
  practiceShown = Date.now();
  const t = PracticeLog.totals(list, PracticeLog.dayKey(new Date()));
  practiceToday.textContent = PracticeLog.formatTime(t.today);
  practiceWeek.textContent  = PracticeLog.formatTime(t.week);
  practiceTotal.textContent = PracticeLog.formatTime(t.all);
}

function renderPractice() {
  const list = practiceList();
  renderPracticeTotals(list);
  practiceLog.hidden = list.length === 0;
  if (!list.length) return;
  const today = PracticeLog.dayKey(new Date());
  renderPracticeWeek(list, today);
  if (!practiceAll.open) return;   // 全部の行とグラフは、開いている間だけ描く（閉じている間は幅が測れない）
  practiceRows.replaceChildren(...list.slice().reverse().map((r) => {
    const tr = document.createElement('tr');
    for (const [tag, text] of [['th', PracticeLog.formatDay(r.day, today)], ['td', r.bpm], ['td', PracticeLog.formatTime(r.sec)]]) {
      const cell = document.createElement(tag);
      if (tag === 'th') cell.scope = 'row';
      cell.textContent = text;
      tr.append(cell);
    }
    return tr;
  }));
  renderPracticeChart(list);
}

/** 直近 7 日の表: 列が日、行が BPM と分。右の端が今日 */
function renderPracticeWeek(list, today) {
  const days = PracticeLog.week(list, today);
  const row = (tr, head, tag, text) => tr.replaceChildren(...[head, ...days.map(text)].map((t, i) => {
    const cell = document.createElement(i ? tag : 'th');
    if (cell.tagName === 'TH') cell.scope = i ? 'col' : 'row';
    cell.textContent = t;
    return cell;
  }));
  row(practiceDays, '日付', 'th', (d) => d.day.slice(5).split('-').map(Number).join('/'));
  row(practiceTempos, 'BPM', 'td', (d) => d.bpm || '—');
  row(practiceMinutes, '分', 'td', (d) => (!d.sec ? '—' : d.sec < 60 ? '<1' : Math.floor(d.sec / 60 + 1e-6)));
}

/** 上がテンポの線、下が時間の棒。横は暦の日で、鳴らさなかった日は空く。右の端が最後に鳴らした日 */
function renderPracticeChart(list) {
  practiceChart.hidden = list.length < 2;
  if (practiceChart.hidden) return;
  const g = PC;
  const end = PracticeLog.dayNumber(list[list.length - 1].day);
  const pts = list.map((r) => ({ ...r, n: PracticeLog.dayNumber(r.day) })).filter((r) => end - r.n < g.MAX_DAYS);
  const days = Math.max(end - pts[0].n + 1, 7);
  const first = end - days + 1;
  const view = Math.max(practiceChart.clientWidth - g.L, 200);
  const dayW = (view - g.R) / Math.min(days, g.SPAN);
  const W = Math.round(dayW * days) + g.R;
  const tempoBottom = g.T + g.TEMPO, timeTop = tempoBottom + g.GAP, timeBottom = timeTop + g.TIME, H = timeBottom + g.B;
  const ax = PracticeLog.tempoAxis(pts.map((p) => p.bpm));
  const top = PracticeLog.minuteTop(Math.max(...pts.map((p) => p.sec)));
  const X = (n) => (n - first + 0.5) * dayW;
  const Y = (v) => tempoBottom - (v - ax.min) / (ax.max - ax.min) * g.TEMPO;
  const add = (svg, name, attrs, text) => {
    const e = document.createElementNS(SVGNS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    svg.appendChild(e);
  };
  const size = (svg, w) => { svg.textContent = ''; svg.setAttribute('width', w); svg.setAttribute('height', H); };

  size(practiceAxis, g.L);
  const label = (y, text, cls) => add(practiceAxis, 'text', { x: g.L - 8, y, 'text-anchor': 'end', class: cls }, text);
  label(12, 'BPM', 'tick');
  for (const v of ax.ticks) label(Y(v) + 4, v, 'tick');
  label(timeTop + 4, `${top}分`, 'tick');
  label(timeBottom + 4, 0, 'tick');

  size(practicePlot, W);
  for (const v of ax.ticks) add(practicePlot, 'line', { x1: 0, x2: W, y1: Y(v), y2: Y(v), class: 'grid' });
  add(practicePlot, 'line', { x1: 0, x2: W, y1: timeTop, y2: timeTop, class: 'grid' });
  const barW = Math.min(dayW - 2, 24);
  for (const p of pts) {
    const h = Math.max(p.sec / 60 / top * g.TIME, 1);
    add(practicePlot, 'rect', { x: X(p.n) - barW / 2, y: timeBottom - h, width: barW, height: h, class: 'bar' });
  }
  add(practicePlot, 'line', { x1: 0, x2: W, y1: timeBottom, y2: timeBottom, class: 'axis' });
  add(practicePlot, 'path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.n)},${Y(p.bpm)}`).join(''), class: 'steps' });
  for (const p of pts) add(practicePlot, 'circle', { cx: X(p.n), cy: Y(p.bpm), r: dayW < 14 ? 3 : 4, class: 'dot' });
  const last = pts[pts.length - 1];
  add(practicePlot, 'text', { x: X(last.n) + 8, y: Y(last.bpm) + 5, class: 'last' }, last.bpm);
  const every = Math.ceil(46 / dayW);
  for (let n = end; n >= first && X(n) >= 16; n -= every) {
    const [, m, d] = PracticeLog.keyOfNumber(n).split('-').map(Number);
    add(practicePlot, 'text', { x: X(n), y: H - 6, 'text-anchor': 'middle', class: 'tick' }, `${m}/${d}`);
  }
  if (W > view + 1) practiceScroll.setAttribute('tabindex', '0');   // 横に送れる時だけ、キーボードでも送れるように
  else practiceScroll.removeAttribute('tabindex');
  practiceScroll.scrollLeft = W;
}

function downloadPracticeCsv() {
  const url = URL.createObjectURL(new Blob([PracticeLog.toCsv(practiceList())], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `metronome-${PracticeLog.dayKey(new Date())}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bindPractice() {
  practiceAll.addEventListener('toggle', renderPractice);
  btnPracticeCsv.addEventListener('click', downloadPracticeCsv);
  const touched = () => { if (practiceRun) { countPractice(); PracticeLog.touch(practiceRun); } };
  for (const type of ['pointerdown', 'keydown', 'input']) document.addEventListener(type, touched, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { touched(); renderPractice(); }
    else savePractice();
  });
  window.addEventListener('pagehide', () => { countPractice(); savePractice(); });
  window.addEventListener('storage', (e) => { if (e.key === PracticeLog.LOG_KEY) renderPractice(); });
  let width = window.innerWidth;
  window.addEventListener('resize', () => {   // 縦にスクロールした時（アドレスバーの出入り）は幅が同じなので描き直さない
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    renderPractice();
  });
}

// =============================================
// 拍子・グルーピング
// =============================================

/**
 * "2+2+3" 形式のグルーピングを検証して正規化する（本体は presets-core.js。登録した設定の読み込みと同じ規則）。
 * 空文字は「グルーピングなし」として '' を返し、不正なら null。
 */
function normalizeGroups(text, beats) {
  return SettingsPresets.normalizeGroups(text, beats);
}

/** 拍子から既定のグルーピングを決める（x/8 以上は 3 または 2 のまとまりに分ける） */
function defaultGroups(beats, unit) {
  if (unit < 8 || beats <= 3) return '';
  if (beats % 3 === 0) return Array(beats / 3).fill(3).join('+');
  if (beats % 2 === 0) return Array(beats / 2).fill(2).join('+');
  return [...Array((beats - 3) / 2).fill(2), 3].join('+');
}

/** グルーピングからアクセント配列を作る（1 拍目 = 強、各グループ頭 = 中、それ以外 = 弱） */
function buildAccents(beats, groups) {
  const accents = Array(beats).fill(1);
  if (groups) {
    let i = 0;
    for (const g of groups.split('+').map(Number)) {
      accents[i] = 2;
      i += g;
    }
  }
  accents[0] = 3;
  return accents;
}

function groupStartIndexes() {
  const starts = new Set();
  if (!settings.groups) return starts;
  let i = 0;
  for (const g of settings.groups.split('+').map(Number)) {
    starts.add(i);
    i += g;
  }
  return starts;
}

function presetKey(beats, unit, groups) {
  return `${beats}/${unit}|${groups}`;
}

/** 拍子を変更（アクセントはグルーピングから作り直す） */
function setMeter(beats, unit, groups) {
  settings.beats   = clamp(beats, BEATS_MIN, BEATS_MAX);
  settings.unit    = NOTE_UNITS.includes(unit) ? unit : 4;
  settings.groups  = normalizeGroups(groups, settings.beats) ?? '';
  settings.accents = buildAccents(settings.beats, settings.groups);
  renderMeter();
  saveSettings();
}

// =============================================
// BPM
// =============================================

/**
 * BPM を設定して UI と保存値を更新する。
 * 再生中でも次の刻みから反映される（リセット不要）。
 */
function applyBPM(bpm) {
  settings.bpm = clamp(bpm, BPM_MIN, BPM_MAX);
  bpmDisplay.textContent = settings.bpm;
  bpmSlider.value = settings.bpm;
  bpmInput.value  = settings.bpm;
  tempoName.textContent = TEMPO_MARKINGS.find(([limit]) => settings.bpm < limit)[1];
  saveSettings();
  requestTrainerChart();
}

// =============================================
// テンポアップの図（スイッチがオンの間だけ出す。D576）
// =============================================

/** 図を描き直す。再生中は、音の予定（scheduler）の中から描かず、次の画面の更新（draw）へ回す */
function requestTrainerChart() {
  if (isPlaying) chartDirty = true;
  else renderTrainerChart();
}

/**
 * 横が小節・縦が BPM の階段（trainer-core.js の plan の値）。目標に着く小節に縦の破線、右の端の印が目標 BPM（欄の値）。
 * 再生中は、再生を始めた時の BPM からの階段に、今の小節の点を置く
 */
function renderTrainerChart() {
  trainerChart.hidden = !settings.trainer.enabled;
  if (trainerChart.hidden) return;
  const t = settings.trainer;
  const start = isPlaying && playStartBpm !== null ? playStartBpm : settings.bpm;
  const ax = TrainerCore.chartAxis(start, t, chartHold, BPM_MAX);
  chartLast = ax;
  const bars = TrainerCore.plan(start, t, ax.bars);
  const at = TrainerCore.arrival(bars, t.target);
  const g = TC, pw = g.W - g.L - g.R, ph = g.H - g.T - g.B;
  const X = (b) => g.L + b / ax.bars * pw;
  const Y = (v) => g.T + ph - (Math.min(Math.max(v, ax.yMin), ax.yMax) - ax.yMin) / (ax.yMax - ax.yMin) * ph;
  const el = (name, attrs, text) => {
    const e = document.createElementNS(SVGNS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    trainerSvg.appendChild(e);
    return e;
  };
  trainerSvg.textContent = '';
  for (const v of ax.ticks) {
    el('line', { x1: g.L, x2: g.W - g.R, y1: Y(v), y2: Y(v), class: v === ax.yMin ? 'axis' : 'grid' });
    el('text', { x: g.L - 12, y: Y(v) + 9, 'text-anchor': 'end', class: 'tick' }, v);
  }
  el('text', { x: g.L - 12, y: g.T - 18, 'text-anchor': 'end', class: 'tick' }, 'BPM');
  el('text', { x: g.L - 12, y: g.H - 14, 'text-anchor': 'end', class: 'tick' }, '小節');
  // 横の目盛りは 1 小節目と右の端の小節、着く小節の数字（どれも小節の真ん中に、同じ並び）。着く小節の数字と重なる端の字は出さない（D584）。
  // 着く小節の数字は、縁取りで階段と破線の上に載るように、破線の後に描く
  const atX = at !== null && at > 1 ? X(at - 0.5) : null;
  const digitW = 16;    // 26px の数字 1 字の幅（viewBox の単位）の見込み
  const labelPad = 4;   // 字の箱の左右の余白。着く小節の字の縁取り（style.css の .arrive-label の stroke-width 8px）の半分
  const labels = TrainerCore.barLabels(at, ax.bars, (b) => X(b - 0.5), (b) => String(b).length * digitW + labelPad * 2);
  const xLabel = (bar, cls) => el('text', { x: X(bar - 0.5), y: g.H - 14, 'text-anchor': 'middle', class: cls }, bar);
  for (const { bar, arrive } of labels) {
    if (bar === 1 || bar === ax.bars) xLabel(bar, arrive ? 'tick arrive-label' : 'tick');
  }
  let d = 'M' + X(0) + ',' + Y(bars[0]);
  bars.forEach((v, i) => { d += 'V' + Y(v) + 'H' + X(i + 1); });
  el('path', { d, class: 'steps' });
  if (atX !== null) {
    el('line', { x1: X(at - 1), x2: X(at - 1), y1: g.T + ph, y2: Y(t.target), class: 'arrive' });
    if (at !== ax.bars) xLabel(at, 'arrive-label');
  }
  if (isPlaying && shownBar >= 1 && shownBar <= ax.bars) {
    el('circle', { cx: X(shownBar - 0.5), cy: Y(settings.bpm), r: 10, class: 'now' });
  }
  // 右の端の印と、そばの目標 BPM（欄の値から）
  const my = Y(t.target);
  el('text', { x: g.W - g.R - 34, y: my + (my < g.T + 40 ? 40 : -16), 'text-anchor': 'end', class: 'target-label' }, t.target);
  trainerMark.style.left = ((g.W - g.R) / g.W * 100) + '%';
  trainerMark.style.top = (my / g.H * 100) + '%';
  trainerMark.setAttribute('aria-label', trainerTarget.getAttribute('aria-label') + ' ' + t.target);
  trainerSvg.setAttribute('aria-label', start + ' BPM → ' + t.target + ' BPM' + (atX !== null ? '、' + at + ' 小節' : ''));
}

/** 印から目標 BPM を入れる。欄を直した時と同じ道（bindNumber の change）で、保存と図の描き直しをする */
function setTrainerTarget(v) {
  const lo = Math.max(toInt(trainerTarget.min, BPM_MIN), BPM_MIN, chartHold ? Math.ceil(chartHold.yMin) : BPM_MIN);
  const hi = Math.min(toInt(trainerTarget.max, BPM_MAX), BPM_MAX, chartHold ? Math.floor(chartHold.yMax) : BPM_MAX);
  const val = Math.min(Math.max(v, lo), hi);
  if (val === settings.trainer.target) return;
  trainerTarget.value = val;
  trainerTarget.dispatchEvent(new Event('change'));
}

/** 印の歩幅（欄の step。無ければ 1） */
function targetStep() {
  return toInt(trainerTarget.step, 0) || 1;
}

function releaseTrainerChart() {
  chartHold = null;
  renderTrainerChart();
}

function bindTrainerChart() {
  trainerMark.addEventListener('focus', () => { if (chartLast) chartHold = chartLast; });
  trainerMark.addEventListener('blur', () => { if (!chartDrag) releaseTrainerChart(); });
  trainerMark.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    e.stopPropagation();   // 画面全体の ↑ ↓（BPM を変える）へ渡さない
    const d = targetStep() * (e.shiftKey ? TARGET_BIG_STEP : 1) * (e.key === 'ArrowUp' ? 1 : -1);
    setTrainerTarget(settings.trainer.target + d);
  });
  trainerMark.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    try { trainerMark.setPointerCapture(e.pointerId); } catch (err) { /* 捕まえられなくても、印の上の動きで動かす */ }
    trainerMark.focus();
    chartDrag = { id: e.pointerId };
    e.preventDefault();
  });
  trainerMark.addEventListener('pointermove', (e) => {
    if (!chartDrag || chartDrag.id !== e.pointerId || !chartLast) return;
    const box = trainerSvg.getBoundingClientRect(), g = TC, ph = g.H - g.T - g.B;
    const y = (e.clientY - box.top) / box.height * g.H;
    const v = chartLast.yMin + (g.T + ph - y) / ph * (chartLast.yMax - chartLast.yMin);
    const step = targetStep();
    setTrainerTarget(Math.round(v / step) * step);
  });
  const up = (e) => {
    if (!chartDrag || chartDrag.id !== e.pointerId) return;
    chartDrag = null;
    if (document.activeElement !== trainerMark) releaseTrainerChart();
  };
  trainerMark.addEventListener('pointerup', up);
  trainerMark.addEventListener('pointercancel', up);
}

// =============================================
// Web Audio API
// =============================================

/** AudioContext を遅延生成（ブラウザの自動再生ポリシー対策） */
function ensureAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    noiseBuffer = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * 0.2), audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  // suspended 状態なら resume（モバイル対策）
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

/** 立ち上がり 2ms → 指数減衰のエンベロープを作り runGain へ接続 */
function envelope(time, peak, decay) {
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(0, time);
  g.gain.linearRampToValueAtTime(peak, time + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, time + decay);
  g.connect(runGain);
  return g;
}

function playBeep(time, freq, peak) {
  const osc = audioCtx.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = freq;
  osc.connect(envelope(time, peak, 0.05));
  osc.start(time);
  osc.stop(time + 0.06);
}

function playWood(time, freq, peak) {
  // 胴鳴り: ピッチが一瞬落ちる三角波
  const osc = audioCtx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq * 1.6, time);
  osc.frequency.exponentialRampToValueAtTime(freq, time + 0.01);
  osc.connect(envelope(time, peak, 0.07));
  osc.start(time);
  osc.stop(time + 0.08);

  // 打撃感: 帯域を絞った短いノイズ
  const noise = audioCtx.createBufferSource();
  noise.buffer = noiseBuffer;
  const bp = audioCtx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq * 2;
  bp.Q.value = 4;
  noise.connect(bp);
  bp.connect(envelope(time, peak * 0.6, 0.015));
  noise.start(time);
  noise.stop(time + 0.02);
}

function playHihat(time, level, peak) {
  const decay = { 3: 0.12, 2: 0.08, 1: 0.05, sub: 0.035 }[level];
  const noise = audioCtx.createBufferSource();
  noise.buffer = noiseBuffer;
  const hp = audioCtx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7000;
  noise.connect(hp);
  hp.connect(envelope(time, peak, decay));
  noise.start(time);
  noise.stop(time + decay + 0.01);
}

/**
 * 指定時刻に 1 音をスケジュール
 * @param {number} time - AudioContext の再生時刻（秒）
 * @param {1|2|3|'sub'} level - アクセント段階（'sub' は細分化の音）
 * @param {number} gainScale - 追加の音量倍率
 */
function playVoice(time, level, gainScale = 1) {
  const peak = LEVEL_GAIN[level] * gainScale;
  if (peak <= 0) return;
  switch (settings.sound) {
    case 'wood':  playWood(time, 800 * LEVEL_PITCH[level], peak); break;
    case 'hihat': playHihat(time, level, peak); break;
    default:      playBeep(time, 880 * LEVEL_PITCH[level], peak);
  }
}

// =============================================
// タイマー（Web Worker）
// =============================================

/**
 * LOOKAHEAD_MS ごとに onTick を呼ぶタイマー。
 * メインスレッドの setTimeout はバックグラウンドタブで大きく間引かれ音が途切れるため、
 * 可能なら Worker 内の setInterval を使う。Worker が使えない環境（file:// 等）では setInterval にフォールバック。
 */
function createTicker(onTick) {
  const src = `let id = null;
    onmessage = (e) => {
      clearInterval(id);
      if (e.data === 'start') id = setInterval(() => postMessage(0), ${LOOKAHEAD_MS});
    };`;
  let worker = null;
  let fallbackId = null;
  let running = false;

  const startFallback = () => {
    clearInterval(fallbackId);
    fallbackId = setInterval(onTick, LOOKAHEAD_MS);
  };

  try {
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = onTick;
    worker.onerror = () => {
      worker = null;
      if (running) startFallback();
    };
  } catch {
    worker = null;
  }

  return {
    start() {
      running = true;
      if (worker) worker.postMessage('start');
      else startFallback();
    },
    stop() {
      running = false;
      if (worker) worker.postMessage('stop');
      clearInterval(fallbackId);
    },
  };
}

// =============================================
// スケジューラー（lookahead パターン）
// =============================================

/** 無音小節トレーニングで現在の小節がミュート対象か */
function isGapBar() {
  const { enabled, playBars, muteBars } = settings.gap;
  return enabled && barCount % (playBars + muteBars) >= playBars;
}

/** 小節の区切りで呼ばれる。テンポアップトレーナーの処理 */
function onBarEnd() {
  barCount++;
  const { enabled, everyBars, step, target } = settings.trainer;
  if (!enabled || barCount % everyBars !== 0 || settings.bpm === target) return;
  applyBPM(TrainerCore.nextBpm(settings.bpm, { step, target }));   // 式は trainer-core.js の 1 か所
}

/**
 * 次の SCHEDULE_AHEAD 秒分の刻みを先行スケジュール。
 * BPM・拍子・細分化の変更は次の刻みから自動反映される。
 */
function scheduler() {
  if (!isPlaying) return;
  countPractice();
  if (practiceRun && Date.now() - practiceSaved >= PRACTICE_SAVE_MS) savePractice();
  const now = audioCtx.currentTime;

  // タブ凍結などで大きく遅れた場合は、溜まった音を一気に鳴らさず仕切り直す
  if (nextNoteTime < now - 0.2) nextNoteTime = now + 0.05;

  while (nextNoteTime < now + SCHEDULE_AHEAD) {
    const sub = SUBDIVISIONS[settings.subdivision];
    const divisions = sub.pattern.length;
    if (subIndex >= divisions) subIndex = 0;          // 細分化を途中で変えた場合
    if (beatIndex >= settings.beats) beatIndex = 0;   // 拍子を途中で変えた場合

    const time   = nextNoteTime;
    const level  = settings.accents[beatIndex];
    const silent = isGapBar();

    if (!silent && sub.pattern[subIndex]) {
      if (subIndex === 0 || sub.offbeat) {
        if (level > 0) playVoice(time, level);
      } else {
        playVoice(time, 'sub', settings.subVolume);
      }
    }

    if (subIndex === 0) {
      visualQueue.push({ time, beat: beatIndex, level, silent, bar: barCount + 1 });
      // 描画が止まっている（バックグラウンド）間に溜まり続けないよう上限を設ける
      if (visualQueue.length > 64) visualQueue.shift();
    }

    nextNoteTime += 60 / settings.bpm / divisions;
    if (++subIndex >= divisions) {
      subIndex = 0;
      if (++beatIndex >= settings.beats) {
        beatIndex = 0;
        onBarEnd();
      }
    }
  }
}

// =============================================
// 再生 / 停止
// =============================================

function startMetronome() {
  const ctx = ensureAudio();
  runGain = ctx.createGain();
  runGain.gain.value = settings.volume;
  runGain.connect(ctx.destination);

  beatIndex = 0;
  subIndex  = 0;
  barCount  = 0;
  visualQueue = [];
  playStartBpm = settings.bpm;
  shownBar = 0;
  // 再生開始時刻を少し先に設定してバッファ確保
  nextNoteTime = ctx.currentTime + 0.06;

  practiceRun = PracticeLog.newRun(ctx.currentTime);
  practiceSaved = Date.now();
  isPlaying = true;
  scheduler();
  ticker.start();
  rafId = requestAnimationFrame(draw);

  btnPlay.textContent = '■ 停止';
  btnPlay.classList.add('playing');
  btnPlay.setAttribute('aria-pressed', 'true');
  metronomeSection.classList.add('playing');
  requestWakeLock();
  window.yzUsed?.();
}

function stopMetronome() {
  countPractice();
  savePractice();
  practiceRun = null;
  isPlaying = false;
  ticker.stop();
  cancelAnimationFrame(rafId);
  visualQueue = [];

  // 先読み済みの音も含めて即座に消す
  if (runGain) {
    const g = runGain;
    g.gain.setTargetAtTime(0, audioCtx.currentTime, 0.005);
    setTimeout(() => g.disconnect(), 100);
    runGain = null;
  }

  clearBeatHighlight();
  shownBar = 0;
  playStartBpm = null;
  chartDirty = false;
  renderTrainerChart();
  btnPlay.textContent = '▶ 再生';
  btnPlay.classList.remove('playing');
  btnPlay.setAttribute('aria-pressed', 'false');
  metronomeSection.classList.remove('playing');
  releaseWakeLock();
  renderPractice();
}

// =============================================
// 画面のスリープ防止（Screen Wake Lock API）
// =============================================

/**
 * 再生中に画面が暗くならないようにする。
 * スマホを譜面台に置いて使うとき、画面が消えると表示が止まり、端末によっては音も止まるため。
 * タブを切り替えるとブラウザが自動で解除するので、戻ってきたら取り直す（visibilitychange）。
 */
async function requestWakeLock() {
  if (!('wakeLock' in navigator) || !settings.wakeLock || !isPlaying || wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    // 取得を待つ間に停止した・設定を切った・別の取得が先に済んだ場合は返す
    if (!isPlaying || !settings.wakeLock || wakeLock) {
      lock.release().catch(() => {});
      return;
    }
    wakeLock = lock;
    lock.addEventListener('release', () => {
      if (wakeLock === lock) wakeLock = null;
    });
  } catch {
    // 省電力モードなどで拒否された場合は何もしない（メトロノーム自体は動く）
  }
}

function releaseWakeLock() {
  if (!wakeLock) return;
  wakeLock.release().catch(() => {});
  wakeLock = null;
}

function togglePlayback() {
  if (isPlaying) stopMetronome();
  else startMetronome();
}

// =============================================
// ビジュアルフィードバック
// =============================================

/**
 * 音の再生時刻に合わせて拍を描画する（requestAnimationFrame ループ）。
 * outputLatency を考慮し、実際に音が聞こえるタイミングに近づける。
 */
function draw() {
  if (!isPlaying) return;
  const heardTime = audioCtx.currentTime - (audioCtx.outputLatency || 0);
  let current = null;
  while (visualQueue.length && visualQueue[0].time <= heardTime) {
    current = visualQueue.shift();
  }
  if (current) {
    showBeat(current);
    if (current.bar !== shownBar) { shownBar = current.bar; chartDirty = true; }   // 小節が替わった時に図の点を送る
  }
  if (chartDirty) { chartDirty = false; renderTrainerChart(); }
  if (Date.now() - practiceShown >= 1000) renderPracticeTotals(practiceList());
  rafId = requestAnimationFrame(draw);
}

function showBeat({ beat, level, silent }) {
  const dots = beatDots.children;
  for (let i = 0; i < dots.length; i++) {
    dots[i].classList.toggle('active', i === beat);
  }
  beatDots.classList.toggle('silent', silent);

  if (silent || level === 0) return;
  clearTimeout(flashTimeout);
  bpmDisplay.classList.remove('beat-flash', 'beat-flash-strong');
  bpmDisplay.classList.add(level === 3 ? 'beat-flash-strong' : 'beat-flash');
  flashTimeout = setTimeout(() => {
    bpmDisplay.classList.remove('beat-flash', 'beat-flash-strong');
  }, 90);
}

function clearBeatHighlight() {
  clearTimeout(flashTimeout);
  bpmDisplay.classList.remove('beat-flash', 'beat-flash-strong');
  beatDots.classList.remove('silent');
  for (const dot of beatDots.children) dot.classList.remove('active');
}

// =============================================
// 描画（拍ドット・拍子表示・各コントロール）
// =============================================

function beatLabel(index, level) {
  return `${index + 1} 拍目: ${LEVEL_LABELS[level]}（タップで切替）`;
}

function renderBeatDots() {
  const starts = groupStartIndexes();
  const dots = settings.accents.map((level, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'beat-dot';
    if (i > 0 && starts.has(i)) dot.classList.add('group-start');
    dot.dataset.index = i;
    dot.dataset.level = level;
    dot.setAttribute('aria-label', beatLabel(i, level));
    const fill = document.createElement('span');
    fill.className = 'beat-fill';
    dot.appendChild(fill);
    return dot;
  });
  beatDots.replaceChildren(...dots);
}

function renderMeter() {
  beatsValue.textContent = settings.beats;
  unitSelect.value = settings.unit;
  if (document.activeElement !== groupsInput) groupsInput.value = settings.groups;
  groupsInput.classList.remove('invalid');
  groupsHint.textContent = '';

  const key = presetKey(settings.beats, settings.unit, settings.groups);
  presetSelect.value = PRESETS.some((p) => presetKey(p.beats, p.unit, p.groups) === key) ? key : 'custom';

  meterLabel.textContent = `${settings.beats}/${settings.unit}`
    + (settings.groups ? `（${settings.groups}）` : '');
  renderBeatDots();
}

function renderPresetOptions() {
  const options = PRESETS.map((p) => {
    const opt = document.createElement('option');
    opt.value = presetKey(p.beats, p.unit, p.groups);
    opt.textContent = `${p.beats}/${p.unit}` + (p.groups ? `（${p.groups}）` : '');
    return opt;
  });
  const custom = document.createElement('option');
  custom.value = 'custom';
  custom.textContent = 'カスタム';
  custom.hidden = true;
  presetSelect.replaceChildren(...options, custom);
}

function renderControls() {
  applyBPM(settings.bpm);
  renderPresetOptions();
  renderMeter();
  renderSavedPresets();
  renderPractice();
  for (const radio of subdivisionRadios) radio.checked = radio.value === settings.subdivision;
  soundSelect.value     = settings.sound;
  volumeSlider.value    = Math.round(settings.volume * 100);
  subVolumeSlider.value = Math.round(settings.subVolume * 100);
  trainerEnabled.checked = settings.trainer.enabled;
  trainerEvery.value     = settings.trainer.everyBars;
  trainerStep.value      = settings.trainer.step;
  trainerTarget.value    = settings.trainer.target;
  gapEnabled.checked = settings.gap.enabled;
  gapPlay.value      = settings.gap.playBars;
  gapMute.value      = settings.gap.muteBars;
  wakeLockToggle.checked = settings.wakeLock;
  wakeLockSetting.hidden = !('wakeLock' in navigator);
}

// =============================================
// タップテンポ
// =============================================

function handleTap() {
  const now = performance.now();
  const last = tapTimes[tapTimes.length - 1];

  // 2 秒以上間隔が空いたら履歴をリセット
  if (last !== undefined && now - last > TAP_RESET_MS) tapTimes = [];

  // テンポを大きく変えて叩き直した場合は、古い履歴を捨てて追従させる
  if (tapTimes.length >= 2) {
    const avg = (last - tapTimes[0]) / (tapTimes.length - 1);
    const interval = now - last;
    if (interval < avg * 0.6 || interval > avg * 1.6) tapTimes = [last];
  }

  tapTimes.push(now);
  if (tapTimes.length > TAP_MAX) tapTimes.shift();

  // タップが 2 回以上あれば平均間隔から BPM を計算
  if (tapTimes.length >= 2) {
    const avgInterval = (tapTimes[tapTimes.length - 1] - tapTimes[0]) / (tapTimes.length - 1);
    applyBPM(60000 / avgInterval);
  }
}

// =============================================
// イベントバインド
// =============================================

function bindEvents() {
  // 再生 / 停止
  btnPlay.addEventListener('click', togglePlayback);

  // BPM 増減（長押しで連続変更）
  setupHoldButton(btnMinus, () => applyBPM(settings.bpm - 1));
  setupHoldButton(btnPlus,  () => applyBPM(settings.bpm + 1));

  // スライダー
  bpmSlider.addEventListener('input', () => applyBPM(toInt(bpmSlider.value, settings.bpm)));

  // 数値入力（空欄・NaN を安全に処理）
  bpmInput.addEventListener('change', () => {
    const val = parseInt(bpmInput.value, 10);
    if (!isNaN(val)) applyBPM(val);
    else bpmInput.value = settings.bpm; // 無効値は現在の BPM に戻す
  });
  bpmInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') bpmInput.blur();
  });

  // タップテンポ
  // pointerdown はタッチ・マウス両方で 1 回だけ発火し、click より反応が速い
  btnTap.addEventListener('pointerdown', (e) => {
    e.preventDefault(); // テキスト選択・スクロール防止
    handleTap();
  });
  btnTap.addEventListener('click', (e) => {
    if (e.detail === 0) handleTap(); // キーボード（Enter）操作
  });

  // 拍ドット: タップでアクセントを 強 → 中 → 弱 → 休 と切替
  beatDots.addEventListener('click', (e) => {
    const dot = e.target.closest('.beat-dot');
    if (!dot) return;
    const i = Number(dot.dataset.index);
    const level = (settings.accents[i] + 3) % 4;
    settings.accents[i] = level;
    dot.dataset.level = level;
    dot.setAttribute('aria-label', beatLabel(i, level));
    saveSettings();
  });

  // 曲ごとの設定の登録
  btnSave.addEventListener('click', handleSaveClick);
  savedList.addEventListener('click', handleSavedListClick);

  bindPractice();

  // 拍子
  presetSelect.addEventListener('change', () => {
    const p = PRESETS.find((x) => presetKey(x.beats, x.unit, x.groups) === presetSelect.value);
    if (p) setMeter(p.beats, p.unit, p.groups);
  });
  setupHoldButton(btnBeatsMinus, () => {
    if (settings.beats > BEATS_MIN) setMeter(settings.beats - 1, settings.unit, defaultGroups(settings.beats - 1, settings.unit));
  });
  setupHoldButton(btnBeatsPlus, () => {
    if (settings.beats < BEATS_MAX) setMeter(settings.beats + 1, settings.unit, defaultGroups(settings.beats + 1, settings.unit));
  });
  unitSelect.addEventListener('change', () => {
    const unit = toInt(unitSelect.value, 4);
    setMeter(settings.beats, unit, defaultGroups(settings.beats, unit));
  });

  // グルーピング: 入力中も有効な値なら即反映、不正なら合計を案内
  groupsInput.addEventListener('input', () => {
    const groups = normalizeGroups(groupsInput.value, settings.beats);
    if (groups === null) {
      groupsInput.classList.add('invalid');
      const sum = groupsInput.value.split('+').reduce((a, b) => a + (parseInt(b, 10) || 0), 0);
      groupsHint.textContent = `合計 ${sum} 拍（${settings.beats} 拍にしてください）`;
      return;
    }
    setMeter(settings.beats, settings.unit, groups);
  });
  groupsInput.addEventListener('change', () => {
    // 不正なまま離れたら元に戻す（拍ドットは再描画しない: 直後のタップを取りこぼすため）
    groupsInput.value = settings.groups;
    groupsInput.classList.remove('invalid');
    groupsHint.textContent = '';
  });

  btnResetAccents.addEventListener('click', () => {
    settings.accents = buildAccents(settings.beats, settings.groups);
    renderBeatDots();
    saveSettings();
  });

  // 細分化
  for (const radio of subdivisionRadios) {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      settings.subdivision = radio.value;
      saveSettings();
    });
  }

  // サウンド
  soundSelect.addEventListener('change', () => {
    settings.sound = SOUNDS.includes(soundSelect.value) ? soundSelect.value : 'beep';
    saveSettings();
  });
  volumeSlider.addEventListener('input', () => {
    settings.volume = toInt(volumeSlider.value, 80) / 100;
    if (runGain) runGain.gain.setTargetAtTime(settings.volume, audioCtx.currentTime, 0.01);
    saveSettings();
  });
  subVolumeSlider.addEventListener('input', () => {
    settings.subVolume = toInt(subVolumeSlider.value, 50) / 100;
    saveSettings();
  });

  // 練習: テンポアップトレーナー / 無音小節
  const bindNumber = (input, min, max, apply) => {
    input.addEventListener('change', () => {
      const val = clamp(toInt(input.value, min), min, max);
      input.value = val;
      apply(val);
      saveSettings();
    });
  };
  trainerEnabled.addEventListener('change', () => {
    settings.trainer.enabled = trainerEnabled.checked;
    saveSettings();
    requestTrainerChart();
  });
  bindNumber(trainerEvery,  1, 64, (v) => { settings.trainer.everyBars = v; requestTrainerChart(); });
  bindNumber(trainerStep,   1, 50, (v) => { settings.trainer.step = v; requestTrainerChart(); });
  bindNumber(trainerTarget, BPM_MIN, BPM_MAX, (v) => { settings.trainer.target = v; requestTrainerChart(); });
  bindTrainerChart();
  gapEnabled.addEventListener('change', () => {
    settings.gap.enabled = gapEnabled.checked;
    saveSettings();
  });
  bindNumber(gapPlay, 1, 64, (v) => { settings.gap.playBars = v; });
  bindNumber(gapMute, 1, 64, (v) => { settings.gap.muteBars = v; });

  // 設定: 画面スリープ防止
  wakeLockToggle.addEventListener('change', () => {
    settings.wakeLock = wakeLockToggle.checked;
    if (settings.wakeLock) requestWakeLock();
    else releaseWakeLock();
    saveSettings();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') requestWakeLock();
  });

  // ホーム画面への追加（インストールできるブラウザでだけボタンを出す）
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // ブラウザ標準の案内の代わりに「設定」のボタンから追加してもらう
    installPrompt = e;
    installSetting.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    installSetting.hidden = true;
  });
  btnInstall.addEventListener('click', async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null; // 同じイベントは 1 回しか使えない
    installSetting.hidden = true;
    prompt.prompt();
    await prompt.userChoice.catch(() => {});
  });

  // キーボードショートカット
  document.addEventListener('keydown', handleShortcut);
  document.addEventListener('keyup', (e) => {
    // ボタンにフォーカスがあるとき Space の keyup で click が二重に発火するのを防ぐ
    if (e.code === 'Space' && e.target.tagName === 'BUTTON') e.preventDefault();
  });
}

/** 文字入力中はショートカットを無効にする（ラジオ・チェックボックス・スライダーは対象外） */
function isTextEntry(el) {
  if (!el) return false;
  if (el.tagName === 'INPUT') return !['radio', 'checkbox', 'range', 'button'].includes(el.type);
  return ['SELECT', 'TEXTAREA'].includes(el.tagName) || el.isContentEditable;
}

/**
 * Space: 再生 / 停止
 * ↑ / ↓: BPM ±1（Shift で ±10）
 * T: タップテンポ
 */
function handleShortcut(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || isTextEntry(e.target)) return;

  if (e.code === 'Space') {
    // 折りたたみの開閉・チェックボックスの切替を優先
    if (e.target.tagName === 'SUMMARY' || e.target.type === 'checkbox') return;
    e.preventDefault();
    if (!e.repeat) togglePlayback();
    return;
  }

  const delta = e.shiftKey ? 10 : 1;
  switch (e.key) {
    case 'ArrowUp':
    case 'ArrowDown':
      if (e.target.tagName === 'INPUT') return; // ラジオ・スライダー本来の矢印操作を優先
      e.preventDefault();
      applyBPM(settings.bpm + (e.key === 'ArrowUp' ? delta : -delta));
      break;
    case 't':
    case 'T':
      if (!e.repeat) handleTap();
      break;
  }
}

/**
 * ボタンを押し続けると callback を繰り返す。
 * - 押した瞬間に 1 回、500ms 以上押し続けると 80ms 間隔で連射
 * - Pointer Events でマウス・タッチを統一的に扱う
 * - キーボード操作（Enter / Space）は click（detail === 0）で 1 回実行
 */
function setupHoldButton(btn, callback) {
  let holdTimer = null;
  let repeatTimer = null;

  const stop = () => {
    clearTimeout(holdTimer);
    clearInterval(repeatTimer);
    holdTimer = repeatTimer = null;
  };

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stop();
    callback();
    holdTimer = setTimeout(() => {
      repeatTimer = setInterval(callback, 80);
    }, 500);
  });
  btn.addEventListener('pointerup', stop);
  btn.addEventListener('pointerleave', stop);
  btn.addEventListener('pointercancel', stop);
  btn.addEventListener('click', (e) => {
    if (e.detail === 0) callback();
  });
  // 長押しでコンテキストメニューが出るのを防ぐ（モバイル）
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}

// =============================================
// 起動
// =============================================
renderControls();
bindEvents();

// オフラインでも使えるように Service Worker を登録する（https または localhost でのみ動作）
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // file:// で開いた場合などは登録できないが、メトロノーム自体は動く
    });
  });
}

/**
 * メトロノーム - practice-core.js（練習記録。画面に依存しない純関数。node --test でも読む）
 *
 * 記録は、日ごとに「BPM → 鳴らした秒数」。その日のテンポは、いちばん長く鳴らした BPM。
 *
 * 数え方の決まり:
 * 1. 時計は音の時計（AudioContext の時刻）。音の予定が途切れた分（端末のスリープ・タブの凍結・着信）は数えない
 * 2. タブを裏にしても、音が鳴っている間は数える
 * 3. 最後の操作（押す・キー・ページに戻る）から IDLE_SEC まで数える。音はその後も鳴るが、次の操作までは数えない
 * 4. 日付は、鳴っているその時の端末の日付。0 時をまたぐと、前の日と次の日に分かれる
 * 5. 1 回の再生のうち、その日の分が MIN_SEC に満たなければ残さない
 * 6. 音量 0 の間は数えない。無音小節は練習のうちなので数える
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PracticeLog = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LOG_KEY = 'web-metronome_practice';
  const MIN_SEC = 10;
  const IDLE_SEC = 30 * 60;
  const DAY_MS = 86400000;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const WEEKDAYS = '日月火水木金土';

  const pad = (n) => String(n).padStart(2, '0');

  /** 端末の時間帯での日付 'YYYY-MM-DD' */
  function dayKey(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /** 日付の計算用の通し番号（夏時間でずれないよう UTC で数える） */
  function dayNumber(key) {
    const [y, m, d] = key.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
  }

  function keyOfNumber(n) {
    return new Date(n * DAY_MS).toISOString().slice(0, 10);
  }

  const isDate = (key) => DATE_RE.test(key) && Number.isFinite(dayNumber(key)) && keyOfNumber(dayNumber(key)) === key;

  /** 保存値から { 日付: { BPM: 秒 } } を作る。読めない日・BPM・秒は捨てる */
  function normalize(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [day, tempos] of Object.entries(raw)) {
      if (!isDate(day) || !tempos || typeof tempos !== 'object') continue;
      const t = {};
      for (const [bpm, sec] of Object.entries(tempos)) {
        const b = Number(bpm);
        if (Number.isInteger(b) && b >= 1 && b <= 500 && typeof sec === 'number' && Number.isFinite(sec) && sec > 0) t[b] = sec;
      }
      if (Object.keys(t).length) out[day] = t;
    }
    return out;
  }

  // ---- 1 回の再生 ----

  /** 再生を始める。now は音の時計（秒） */
  function newRun(now) {
    return { last: now, idle: 0, parts: {} };
  }

  /** 操作があった */
  function touch(run) {
    run.idle = 0;
  }

  /**
   * 前の呼び出しから鳴っていた分を足す。
   * now: 音の時計（秒） / due: 次に鳴らす予定の時刻（秒。これを過ぎた分は音が途切れている） / day: 今の日付 / bpm / audible: 音量が 0 でない
   */
  function tick(run, { now, due, day, bpm, audible }) {
    const played = Math.min(now, due) - run.last;
    run.last = now;
    if (!(played > 0) || !audible) return;
    const sec = Math.min(played, Math.max(IDLE_SEC - run.idle, 0));
    run.idle += played;
    if (sec <= 0) return;
    const part = run.parts[day] || (run.parts[day] = { total: 0, tempos: {} });
    part.total += sec;
    part.tempos[bpm] = (part.tempos[bpm] || 0) + sec;
  }

  /** 記録に、再生の分（MIN_SEC 以上の日だけ）を足した新しい記録を返す。元の記録も再生も変えない */
  function merge(log, run) {
    const out = { ...log };
    for (const [day, part] of Object.entries(run ? run.parts : {})) {
      if (part.total < MIN_SEC) continue;
      const t = { ...out[day] };
      for (const [bpm, sec] of Object.entries(part.tempos)) t[bpm] = Math.round(((t[bpm] || 0) + sec) * 1000) / 1000;
      if (Object.keys(t).length) out[day] = t;
    }
    return out;
  }

  /** merge した分を保存した後に、再生の側から外す（同じ分を 2 回足さない）。total は残し、続きの分は MIN_SEC を待たない */
  function settle(run) {
    for (const part of Object.values(run.parts)) if (part.total >= MIN_SEC) part.tempos = {};
  }

  // ---- 見せる形 ----

  /** 日ごとの行（古い順）: { day, bpm: いちばん長く鳴らした BPM（同じ長さなら速いほう）, sec } */
  function rows(log) {
    return Object.keys(log).sort().map((day) => {
      let bpm = 0, best = 0, sec = 0;
      for (const [b, s] of Object.entries(log[day])) {
        sec += s;
        if (s > best || (s === best && Number(b) > bpm)) { best = s; bpm = Number(b); }
      }
      return { day, bpm, sec };
    });
  }

  /** 今日までの 7 日（古い順。鳴らしていない日も入れる）: { day, bpm, sec }。鳴らしていない日の bpm と sec は 0 */
  function week(list, today) {
    const n = dayNumber(today);
    return Array.from({ length: 7 }, (_, i) => {
      const day = keyOfNumber(n - 6 + i);
      return list.find((r) => r.day === day) || { day, bpm: 0, sec: 0 };
    });
  }

  /** 今日・今週（月曜から）・合計の秒 */
  function totals(list, today) {
    const n = dayNumber(today);
    const monday = n - (n + 3) % 7;   // 1970-01-01（0）は木曜
    const out = { today: 0, week: 0, all: 0 };
    for (const { day, sec } of list) {
      const d = dayNumber(day);
      out.all += sec;
      if (d === n) out.today += sec;
      if (d >= monday && d <= n) out.week += sec;
    }
    return out;
  }

  /** 「45秒」「12分」「1時間5分」。端数は切り捨て */
  function formatTime(sec) {
    const s = Math.floor(sec + 1e-6);
    if (s < 60) return s ? `${s}秒` : '0分';
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}分`;
    return `${Math.floor(m / 60)}時間` + (m % 60 ? `${m % 60}分` : '');
  }

  /** 「12/23（水）」。今年でなければ年を付ける */
  function formatDay(day, today) {
    const [y, m, d] = day.split('-').map(Number);
    const w = WEEKDAYS[(dayNumber(day) + 4) % 7];
    return (day.slice(0, 4) === today.slice(0, 4) ? '' : `${y}/`) + `${m}/${d}（${w}）`;
  }

  /** CSV（Excel で開けるよう BOM と CRLF。時間は 時:分:秒） */
  function toCsv(list) {
    const lines = list.map(({ day, bpm, sec }) => {
      const s = Math.floor(sec + 1e-6);
      return `${day},${bpm},${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
    });
    return '\uFEFF' + ['日付,BPM,時間', ...lines].join('\r\n') + '\r\n';
  }

  /** BPM の軸: 全部の値を挟む、切りのよい目盛り（2〜5 本） */
  function tempoAxis(values) {
    const lo = Math.min(...values), hi = Math.max(...values);
    const step = [5, 10, 20, 50, 100, 200].find((s) => Math.ceil(hi / s) - Math.floor(lo / s) <= 4);
    const min = Math.floor(lo / step) * step;
    const max = Math.max(Math.ceil(hi / step) * step, min + step);
    const ticks = [];
    for (let v = min; v <= max; v += step) ticks.push(v);
    return { min, max, ticks };
  }

  /** 時間の軸の上の端（分） */
  function minuteTop(sec) {
    const m = sec / 60;
    return [5, 10, 15, 30, 60, 90, 120, 180, 240, 360, 480, 720, 1440].find((t) => m <= t) || 1440;
  }

  return {
    LOG_KEY, MIN_SEC, IDLE_SEC, dayKey, dayNumber, keyOfNumber, normalize, newRun, touch, tick, merge, settle,
    rows, week, totals, formatTime, formatDay, toCsv, tempoAxis, minuteTop,
  };
});

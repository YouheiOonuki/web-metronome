/**
 * メトロノーム - presets-core.js（曲ごとの設定の登録。画面に依存しない純関数。node --test でも読む）
 *
 * - 登録するのは BPM・拍子（拍数・分母・グルーピング）・拍ごとのアクセント・細分化。音色や音量は曲ごとに変えないので入れない
 * - 名前は登録した時点の設定から自動で付く（「♩=120 4/4」）。あとから変えられる
 * - 上限 30 件。同じ設定（名前は見ない）は 2 つ目を足さない
 * - 保存の鍵は PRESETS_KEY の 1 つ（今の設定の鍵 metronome-settings とは別）
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SettingsPresets = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PRESETS_KEY = 'web-metronome_presets';
  const MAX_PRESETS = 30;
  const MAX_NAME = 24;
  const BPM_MIN = 1, BPM_MAX = 500;
  const BEATS_MIN = 1, BEATS_MAX = 16;
  const NOTE_UNITS = [2, 4, 8, 16];
  const SUBDIVISIONS = ['quarter', 'eighth', 'triplet', 'sixteenth', 'shuffle', 'offbeat'];

  /** "2+2+3" 形式のグルーピングを検証して正規化する。空文字は '' を返し、不正なら null */
  function normalizeGroups(text, beats) {
    const t = String(text == null ? '' : text).replace(/\s+/g, '');
    if (t === '') return '';
    if (!/^\d+(\+\d+)*$/.test(t)) return null;
    const parts = t.split('+').map(Number);
    if (parts.some((p) => p < 1)) return null;
    if (parts.reduce((a, b) => a + b, 0) !== beats) return null;
    return parts.join('+');
  }

  const intIn = (v, min, max) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), min), max) : null;
  };

  /** 自動の名前。同じ拍子でグルーピングが違うものを見分けられるよう、あれば括弧で足す */
  function autoName(p) {
    return `♩=${p.bpm} ${p.beats}/${p.unit}` + (p.groups ? `（${p.groups}）` : '');
  }

  function cleanName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  }

  /** 1 件を読む。読めなければ null。accents が合わなければ null（呼ぶ側が拍子から作り直す） */
  function normalizeEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const bpm = intIn(raw.bpm, BPM_MIN, BPM_MAX);
    const beats = intIn(raw.beats, BEATS_MIN, BEATS_MAX);
    if (bpm === null || beats === null) return null;
    const unit = NOTE_UNITS.includes(raw.unit) ? raw.unit : 4;
    const groups = normalizeGroups(raw.groups, beats) ?? '';
    const accents = Array.isArray(raw.accents) && raw.accents.length === beats
      && raw.accents.every((v) => Number.isInteger(v) && v >= 0 && v <= 3)
      ? raw.accents.slice() : null;
    const subdivision = SUBDIVISIONS.includes(raw.subdivision) ? raw.subdivision : 'quarter';
    const p = { name: '', bpm, beats, unit, groups, accents, subdivision };
    p.name = cleanName(raw.name) || autoName(p);
    return p;
  }

  /** 名前を見ずに、設定が同じか */
  function sameSettings(a, b) {
    return a.bpm === b.bpm && a.beats === b.beats && a.unit === b.unit && a.groups === b.groups
      && a.subdivision === b.subdivision && JSON.stringify(a.accents) === JSON.stringify(b.accents);
  }

  /** 保存値・ファイルの値から一覧を作る。読めない件・同じ設定の 2 件目・31 件目以降は捨てる */
  function normalizeList(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const r of raw) {
      const p = normalizeEntry(r);
      if (!p || out.some((q) => sameSettings(q, p))) continue;
      out.push(p);
      if (out.length >= MAX_PRESETS) break;
    }
    return out;
  }

  /** いまの設定を足す。status: 'added' | 'duplicate'（index は既にある行） | 'full' | 'invalid'。元の配列は変えない */
  function addPreset(list, current) {
    const p = normalizeEntry({ ...current, name: '' });
    if (!p) return { list, status: 'invalid', index: -1 };
    const dup = list.findIndex((q) => sameSettings(q, p));
    if (dup !== -1) return { list, status: 'duplicate', index: dup };
    if (list.length >= MAX_PRESETS) return { list, status: 'full', index: -1 };
    return { list: [...list, p], status: 'added', index: list.length };
  }

  function removePreset(list, index) {
    return list.filter((_, i) => i !== index);
  }

  /** 名前を変える。空にしたら自動の名前に戻す */
  function renamePreset(list, index, name) {
    return list.map((p, i) => (i === index ? { ...p, name: cleanName(name) || autoName(p) } : p));
  }

  /** 画面の今の設定の中から、登録する分だけを取り出す */
  function pickCurrent(s) {
    return { bpm: s.bpm, beats: s.beats, unit: s.unit, groups: s.groups, accents: s.accents, subdivision: s.subdivision };
  }

  return {
    PRESETS_KEY, MAX_PRESETS, MAX_NAME, BPM_MIN, BPM_MAX, BEATS_MIN, BEATS_MAX, NOTE_UNITS, SUBDIVISIONS,
    normalizeGroups, autoName, normalizeEntry, normalizeList, sameSettings, addPreset, removePreset, renamePreset, pickCurrent,
  };
});

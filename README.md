# 無料オンラインメトロノーム

ブラウザだけで動くメトロノームです。
API を一切使用せず、HTML / CSS / JavaScript の静的サイトとして構築されています。
ホーム画面に追加すれば、オフラインでもアプリのように使えます（PWA）。

公開 URL: **https://yorozu-craft.com/web-metronome/**

## 機能一覧

### テンポ
- **BPM 設定**: 1〜500 BPM。スライダー・数値入力・＋／－ボタン（長押しで連続変更）
- **タップテンポ**: TAP ボタン連打で BPM を計測（直近 8 回の平均。テンポを変えて叩き直すと追従）
- **テンポ表示**: BPM に応じて Andante / Allegro などを表示
- **正確な発音**: Web Audio API の lookahead スケジューラー。Web Worker タイマーでバックグラウンドタブでも途切れにくい

### 拍子・リズム
- **拍子**: 1〜16 拍 × 分母 2/4/8/16。4/4・3/4・6/8 から 5/8・7/8・11/8 などの変則拍子までプリセット収録
- **グルーピング**: `2+2+3` のように入力すると、各グループの頭に中アクセントが付く
- **アクセント**: 拍インジケーターをタップして拍ごとに 強 → 中 → 弱 → 休符 を切替
- **細分化**: なし / 8分 / 3連 / 16分 / シャッフル / 裏拍のみ

### 練習モード
- **テンポアップ**: N 小節ごとに ±X BPM、目標 BPM まで。スイッチがオンの間、小節と BPM の階段の図を出し、右の端の印を上下に引くと目標 BPM が変わる（進み方の式は `trainer-core.js`）
- **無音小節**: X 小節再生して Y 小節無音（体内テンポの確認）

### その他の機能
- **音色・音量**: 電子音 / ウッドブロック / ハイハット。全体音量と細分化の音量を個別調整
- **再生中は画面を消さない**: Screen Wake Lock API（対応ブラウザのみ）
- **キーボード操作**: Space で再生/停止、↑↓ で BPM ±1（Shift で ±10）、T でタップ
- **練習記録**: 再生を止めると、その日の BPM（いちばん長く鳴らした値）と時間が残る。開いた時に見えるのは今週の合計と直近 7 日（BPM と分）だけで、「すべての記録」を開くと全部の日の行・テンポの線と時間の棒・今日／合計・CSV（幅 390 で全長を 3 画面の内に）。`web-metronome_practice` に { 日付: { BPM: 秒 } } で保存。数え方の決まりは `practice-core.js` の頭
- **設定の記憶**: BPM・拍子・アクセントなどを localStorage に保存し、次回起動時に復元

### ブラウザピアノ（`/web-metronome/piano/`、2026-09-25 追加）
- **鍵盤**: 画面の幅に合わせて白鍵 8・15・22・29 本（スマホ横向きで 2 オクターブ＋1、パソコンで 3 オクターブ＋1）。◀ ▶・← → で白鍵 1 つずつ動かす（どの白鍵からでも始められる。例 F3〜F5）。長押し・Shift＋クリック・Shift＋← → で 1 オクターブ。A0〜C8 の中で止まり、黒鍵からは始めない（`piano-core.js` の `shiftStart`・`clampStart`）。MIDI キーボードの音は鍵盤の外でも鳴る（画面は動かさない）
- **タップ**: Pointer Events で指ごとに押している鍵を持つので、複数の指で和音。指をすべらせると隣の鍵へ
- **パソコンのキー**: `KeyboardEvent.code`（キーの物理的な位置）で割り当てる。Z 段＝白鍵・A 段＝黒鍵、Q 段・数字の段＝1 オクターブ上。Z は左はしの白鍵を含むオクターブのド（`keyboardBase`）。左はしの白鍵を Z にするとファ始まりで V が黒鍵になるなど白黒がずれるので、Z はいつもドにする。同じオクターブの中で動かしても割り当ては変わらない。JIS と US で印字が違うのは `BracketLeft`（@／[）・`Equal`（^／=）・`BracketRight`（[／]）の 3 つだけで、画面の文字は `navigator.keyboard.getLayoutMap()` か、押された `key` から合わせる
- **音**: 録音した音は使わず Web Audio で合成（ピアノは倍音の PeriodicWave ×2 のうなり、ローパスの動き、2 段の減衰、打鍵のノイズ）。A4 = 440 Hz の 12 平均律。最初の操作の中で AudioContext を作って resume
- **音色**: ピアノ・エレピ・オルガン・オルゴール・シンセ・ストリングス風の 6 つ（すべて合成）。`piano-core.js` の `voiceDesign(midi, timbre)` が倍音・発振器の数（1〜2）・ローパス・音量の形（立ち上がり → 1 段目 → 消える／押している間鳴る）・離したときの消え方を返す。出力の最後にソフトクリップ（0.8 までは素通し）を入れ、10 音の和音を音量最大で鳴らしても 1.0 を超えない（オフラインで書き出して確認）
- **MIDI キーボード**: Web MIDI API。「音色」の中の「MIDI キーボードをつなぐ」を押したときだけ `navigator.requestMIDIAccess({ sysex: false })` を呼ぶ。ノートオン・オフ（ベロシティ 0 のノートオンはオフ）、ベロシティ → 音量（127 で画面の鍵盤と同じ大きさ）、CC64（ダンパーペダル）、CC120・123（全部止める）。16 チャンネルすべてを受け、入力とチャンネルごとに押している鍵を持つ。機器の抜き差しは `statechange` で追う。受けるだけで何も送らない。Safari（Mac・iOS）は非対応（MDN の対応表）で、そのときは案内を出す
- **そのほか**: 音名（ドレミ／CDE／なし）、サステイン（ボタンか Space を押している間）、音量、4 拍のクリック（BPM 30〜240）。設定（音色・左はしの白鍵 `start` を含む）は `web-metronome_piano` に保存。以前の `start`（ドだけ 24〜96）はそのまま同じドとして読む
- **メトロノームと同列**: 両方の画面の上端に同じ「メトロノーム｜ピアノ」の切り替え（2026-10-03 からドラムを足して 3 つ。横向きのスマホのバーは間と音量の幅を詰めて「使い方」まで 1 行に収める）（`nav.mode-switch`、今の画面に `aria-current="page"`、各 44px 以上）。URL は変えない（2026-09-27、オーナー指摘「導線が悪すぎ。同列にするか、独立させるか」）。横向きのスマホ（高さ 480px 以下）では絵だけにしてバーを 1 行に収める
- **鍵盤の下にリンクを置かない**: 横向きのスマホで、鍵盤のすぐ下のフッター（プライバシーポリシーなど）に指が当たる誤タップが続いたため（2026-09-27）、フッターをやめ、yorozu-craft トップ・運営者情報・プライバシーポリシーは「音色」を開いたところの「このサイト」と使い方ページに置いた。画面はちょうど 1 画面（100dvh・safe-area）で、`html`・`body` は `overflow: hidden`・`overscroll-behavior: none`、鍵盤は `touch-action: none`。確認は Playwright のタッチ（844×390 で鍵盤の下端をなぞる・下端から下 47px までと上端のタップで、ページが移らない）
- **広告**: 弾く画面（`piano/index.html`）は全画面の楽器なので AdSense の meta だけ。使い方（`piano/guide.html`）は通常の自動広告
- **テスト**: `npm test`（`tests/piano.test.js`。周波数・キーの割り当て・鍵盤の範囲・白鍵 1 つずつの移動と端・音域の表示・音色の設計・MIDI メッセージの読み方・設定の正規化・ページの決まり）

### カポ・移調の計算（`/web-metronome/capo/`、2026-10-03 追加。yorozu-plans 企画書 62・K39）
- **入力**: コード譜（歌詞ごと貼ってよい）・キーを変える（−6〜+6 半音）・弾くときのカポ（0〜7）。くわしく入れるに「譜面のカポ」（カポ付きの形で書かれた譜面を鳴る音に直す）
- **計算**（`capo/capo-core.js`、DOM なし・Node でも読める）: 根音と分数コードの低音だけを半音で動かし、`m7`・`sus4` などはそのまま。コードとして読む語は、根音（A〜G と # ♯ b ♭）の後ろが決まった文字（m・maj・7・sus・add・dim・( ) など）だけのもの（英単語の Bad・Go は読まない）。キーは長調のダイアトニック三和音にいちばん多く入るものを推し、最初のコードが平行調の主和音なら短調とする。♯と♭は鳴るキーの調号（F・B♭・E♭・A♭・D♭ とその平行調は♭、F# を含むほかは♯）
- **カポの早見表**: 0〜7 フレットごとに弾くフォームと「押さえやすいフォーム」（セーハなしの基本の形 27 個。一覧は `OPEN_SHAPE_LIST` と `capo/guide.html` で、テストで一致を確かめる）の数。同数なら低いフレットを「いちばん多い」にする
- **ダイアトニックコード表**: 長調 12・短調 12（自然的短音階）の三和音と四和音
- **保存しない**: localStorage は使わない（消すボタンは不要）。共有リンクは `#c=<譜面>&k=<半音>&p=<カポ>&s=<譜面のカポ>`。印刷は結果の譜面だけ
- **開いた時点の例**: 欄が空の間は、欄の placeholder のコード（F B♭ Gm C）の答えと早見表を「例」の印つきで見せる。欄・共有リンクには書かず、印刷にも出さない
- **広告**: 計算の道具なので通常の自動広告（index・guide とも）
- **テスト**: `tests/capo.test.js`

### ドラムマシン（`/web-metronome/drum/`、2026-10-03 追加。企画は yorozu-plans の `docs/65_ドラムマシン.md`、ROADMAP K38）
- **打ち込み**: 12 音（クラッシュ・チャイナ・ライド・ライドベル・オープン HH・ハイハット・ハイタム・ロータム・クラップ・リム・スネア・キック）× マス。マスを押すたびに 強 → 弱 → 空。狭い画面は拍の切れ目で段に折り返す（`drum-core.js` の `rowChunk`）。広い画面は音の名前、狭い画面は 2 文字の略号
- **拍子**: 分子 1〜16 × 分母 2・4・8・16。マスの細かさは 8 分・16 分・3 連（8 分 3 連）。1 小節のマス数 = 分子 × (8・16・12) ÷ 分母 で、割り切れない組み合わせ（7/8 の 3 連など）は選べない。小節は 1〜4（合計 128 マスまで）
- **テンポ**: BPM 20〜300 を数字か − ＋ で。1 拍と数える音符は 4 分・8 分・付点 4 分から選ぶ。スイング 50〜75%（8 分・16 分のとき、2 マス目ごとに (スイング×2−1) マス遅らせる）
- **プリセット**: 8 ビート・16 ビート・4 つ打ち・シャッフル・ワルツ・6/8・5/4・7/8（自作の型）
- **音**: 録音した音は使わず Web Audio で合成（`drum-synth.js`。音のファイルを持たないのでライセンスの確認が要らない）。鳴らすときと WAV の書き出しで同じ関数を使う。再生は 25 ms ごとに 0.12 秒先までを予約する先読み
- **キット**: 標準とメタル（`drum-core.js` の `KITS`）。標準は `drum-synth.js` の `hit` と全体の圧縮 1 つ。メタルは `drum-voices.js` が 1 打ごとの波形を計算で作り（圧縮も 1 打の中で済ませる）、全体の圧縮は置かない。連打のばらつき（音量 ±0.8 dB・高さ ±1.2%）は「何周目・何マス目」から決まるので、再生と WAV で同じになる。ライド・ライドベル・チャイナは両方のキットで `drum-voices.js` の波形
- **書き出し**: MIDI ファイル（SMF フォーマット 0・分解能 480・テンポと拍子のメタイベントつき・General MIDI の打楽器の音の番号・チャンネルは 1〜16 で既定 10）と WAV（OfflineAudioContext で描いて 44.1 kHz・16 bit・モノラル。5 分まで）。どちらも端末の中で作る
- **MIDI 機器に送る**: Web MIDI の出力。ボタンを押したときだけ `requestMIDIAccess({ sysex: false })`。ノートオン・オフだけを送り、止めたら CC123
- **保存**: `web-metronome_drum`（打ち込み・テンポ・拍子・音量・回数・チャンネル・キット）。ファイルへの書き出し・読み込み（`{ tool: 'web-metronome', version: 1, data: { 'web-metronome_drum': … } }`）、共有リンク `#p=`（打ち込み・テンポ・拍子・キットだけ。標準以外のキットは `~kit:metal` の段で足し、段が無いリンクは標準で開く）、消すボタン
- **広告**: 打ち込む画面は AdSense の meta だけ（ピアノと同じ）。使い方（`drum/guide.html`）は通常の自動広告
- **テスト**: `tests/drum.test.js`（マス数・秒数・スイング・正規化・見本・共有リンク・MIDI ファイルを読み直して音の位置とテンポ・拍子・チャンネル・WAV の頭と値・ページの決まり）、`tests/drum-kit.test.js`（標準のキットの音の作り方が変わらないこと・メタルの波形の帯域と長さと ♩=240 の立ち上がり・ばらつき・キットのリンク）

### PWA（ホーム画面に追加・オフライン）
- **manifest.webmanifest**: アプリ名・アイコン・表示モード（standalone）
- **sw.js（Service Worker）**: ネットワーク優先でファイルをキャッシュ。オンラインなら常に最新、オフラインならキャッシュで動く
  - yorozu-craft.com の各ツールは同じオリジンでキャッシュ領域を共有するため、キャッシュ名は `web-metronome-` で始め、ほかのツールのキャッシュには触れない
  - スコープは `/web-metronome/` だけなので、トップページやほかのツールには影響しない
  - 新しいファイルを追加したら `sw.js` の `PRECACHE_URLS` にも追加する（オフラインで開けるようにするため）
- **インストールボタン**: インストールできるブラウザでは「設定」に「ホーム画面に追加」を表示

### SEO・AdSense対応
- **SEO最適化**: meta description、Open Graph（共有用画像つき）、Twitter Card、JSON-LD構造化データ（WebApplication + FAQPage）
- **AdSense審査対応**: 使い方ガイド・FAQ、運営者情報・免責事項、プライバシーポリシー、全ページ共通のナビゲーション、sitemap.xml
- **広告**: 全ページの `<head>` の AdSense タグによる自動広告。空の広告枠は置かない
- **アクセス解析**: Cloudflare Web Analytics（Cookie 不使用）を全ページに設置

## ファイル構成

```
web-metronome/
├── index.html              # メインHTML（SEOメタタグ・構造化データ含む）
├── style.css               # スタイルシート（先頭の yorozu-common の印の間はサイト共通の部品。手で直さない。正本は youheioonuki.github.io の tools/common/）
├── main.js                 # アプリケーションロジック
├── trainer-core.js         # テンポアップの進み方（nextBpm・plan。onBarEnd と図が呼ぶ。node --test でも読む）
├── practice-core.js        # 練習記録（数え方・集計・CSV。node --test でも読む）
├── sw.js                   # Service Worker（オフライン対応）
├── manifest.webmanifest    # PWA の設定（アプリ名・アイコンなど）
├── guide.html              # 使い方ガイド・よくある質問
├── about.html              # yorozu-craft 共通の運営者情報（../about.html）へ移動する案内ページ
├── privacy-policy.html     # yorozu-craft 共通のプライバシーポリシー（../privacy-policy.html）へ移動する案内ページ
├── favicon.svg             # ファビコン
├── icon-192.png            # アプリアイコン（192x192）
├── icon-512.png            # アプリアイコン（512x512）
├── icon-maskable-512.png   # アプリアイコン（Android の丸・角丸マスク用）
├── apple-touch-icon.png    # iPhone / iPad のホーム画面用アイコン（180x180）
├── og-image.png            # SNS共有用画像（1200x630）
├── piano/                  # ブラウザピアノ（index.html・guide.html・piano-core.js・synth.js・piano.js・piano.css）
├── drum/                   # ドラムマシン（index.html・guide.html・drum-core.js・drum-voices.js・drum-synth.js・drum.js・drum.css）
├── tests/                  # node --test のテスト（piano.test.js・drum.test.js・reset-storage.test.js）
├── package.json            # npm test
├── .github/workflows/test.yml
├── sitemap.xml             # サイトマップ
├── .gitignore              # 秘密情報・退避コピーの除外設定
└── README.md               # このファイル
```

## ローカルでの動作確認

```bash
# クローン
git clone https://github.com/YouheiOonuki/web-metronome.git
cd web-metronome

# ローカルサーバー（Service Worker は http://localhost でも動く）
python -m http.server 8000
# → http://localhost:8000 でアクセス
```

> `index.html` をブラウザで直接開いてもメトロノームは動きますが、`file://` では Service Worker（オフライン対応）が動きません。

## 公開 URL と構成

公開 URL: **https://yorozu-craft.com/web-metronome/**

独自ドメイン `yorozu-craft.com` は、ユーザーサイト用リポジトリ `youheioonuki.github.io` に設定しています。
GitHub Pages の仕組みにより、Pages を有効にしたリポジトリは自動で `yorozu-craft.com/<リポジトリ名>/` で配信されます。
このリポジトリ自体には独自ドメインの設定（CNAME）は不要です。

- `robots.txt` は検索エンジンがドメイン直下のものしか読まないため、`youheioonuki.github.io` リポジトリ側で管理し、このツールの `sitemap.xml` をそこに登録しています。
- フッターの「yorozu-craft トップ」は相対パス `../` なので、ドメインが変わっても動きます。
- Search Console に送信するサイトマップ: `https://yorozu-craft.com/web-metronome/sitemap.xml`

### このリポジトリの Pages 設定
1. **Settings** → **Pages** を開く
2. **Source** を `Deploy from a branch`、**Branch** を `main` / `/ (root)` にして **Save**

## 広告について

広告は、全ページの `<head>` に入れた AdSense タグ（`google-adsense-account` のメタタグと `adsbygoogle.js`）による**自動広告**で表示されます。Google が自動で位置を決めるので、空の広告枠は置いていません。

広告の位置を自分で指定したくなった場合は、`index.html` と `guide.html` のフッター内にある次のコメントの位置に、AdSense で作った広告ユニットのコードを入れてください。

```html
<!-- AD_PLACEHOLDER: 広告の位置を指定する場合はここに AdSense の広告ユニットを入れる（今は全ページの <head> のタグによる自動広告） -->
```

## AdSense 審査対策チェックリスト

- [x] プライバシーポリシー・運営者情報・免責事項（yorozu-craft 共通ページ `../privacy-policy.html` / `../about.html`）
- [ ] お問い合わせ窓口（現在は未設置。審査で求められたら追加）
- [x] 全ページ共通のナビゲーション
- [x] 十分なテキストコンテンツ（使い方ガイド + FAQ）
- [x] sitemap.xml（robots.txt はドメイン直下で管理）
- [x] 独自ドメイン（yorozu-craft.com）

## SEO対策チェックリスト

- [x] title / meta description（キーワード最適化済み）
- [x] Open Graph / Twitter Card メタタグ（共有用画像 og-image.png）
- [x] JSON-LD構造化データ（WebApplication + FAQPage）
- [x] canonical URL
- [x] セマンティックHTML（nav, main, section, article, header, footer）
- [x] ARIA属性（aria-label, aria-live, role）
- [x] sitemap.xml（robots.txt はドメイン直下で管理）
- [x] レスポンシブデザイン

## 今後追加予定の機能

- [ ] 複合拍子の BPM 基準切替（6/8 を付点4分 = 60 のように数える）
- [ ] 小節ごとに拍子が変わるシーケンス（例: 7/8 → 4/4 の繰り返し）
- [x] 設定プリセットの保存（曲ごとに BPM・拍子を登録）
- [ ] スイング率の調整（シャッフルの跳ね具合）
- [ ] カウントイン

## ライセンス

MIT

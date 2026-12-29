# KINETIC LAB 2D — 技術仕様書 (SPEC.md)

> **AI 開発・保守ルール（必読）**
> 1. 新機能の追加・既存機能の改修・バグ修正を行う際は、**必ず最初に本 `SPEC.md` を参照**し、物理ループ順序・データ構造・ゼロアロケーション制約・相転移暴発防止策を破壊しない設計とすること。
> 2. コードベース（プロパティ・実行順序・ファイル構成・制約ルール・キャッシュバージョン等）に変更を加えた際は、**コードの変更と同時に必ず本 `SPEC.md` も最新の状態へ自動更新すること**。

---

## 1. ファイル構成と役割

ビルドツール不要（Zero-Build）の静的 HTML / CSS / ES Modules 構成（GitHub Pages `main` ブランチ直配信対応）。物理演算コアはローカル同梱の Matter.js `0.20.0` を使用する。

| ファイルパス | 担当領域・役割 |
| :--- | :--- |
| `index.html` | アプリケーション DOM 骨格（トップバー［重力・風/空気抵抗・空間枠 `#btn-bounds`・背景/地面テーマ `#btn-theme`＆ポップオーバー `#theme-popover`・スナップ間隔切替 `#btn-snap-size`・マルチ可視化 `#btn-thermo`・演出品質切替 `#btn-vfx`・ジャンル別設定 `#btn-settings` 含む］、カメラ追従ピル `#follow-pill`［`ぴったり/滑らか`・`中央戻し`・`解除`］、ジャンル別設定モーダル `#settings-modal`［4タブ: 環境設定/シミュレーション/表示・操作/プロジェクト］、液体上限なし警告ダイアログ `#unlimited-fluid-modal`、Undo/Redo ＆ JSON 保存/読込ボタン、FPS/物体数 HUD、右インスペクタ、下部お気に入り＆6カテゴリツールバー、左下ライブ操縦キー HUD、右下ショートカット一覧）および ES Modules `importmap`（現在 `?v=38` キャッシュバスター管理）。 |
| `style.css` | ダークラボ / CAD 風グラスモーフィズム UI スタイル。`.bottom-stack`（`width: max-content` と左右 HUD 非干渉 `max-width`）によるボトムドック自動整列、インスペクタ、サーモ切替、キー録音ボタン、JSON ドロップオーバーレイ（`body.json-dragover`）等のレイアウト定義。 |
| `vendor/matter.min.js` | Matter.js `0.20.0` 本体（`window.Matter` としてグローバル公開）。 |
| `src/main.js` | アプリ全体の統括コントローラ（`KineticLabApp`）。`requestAnimationFrame` ループと 120Hz 固定ステップアキュムレータ管理、マウス／ホイール／キーボード入力（張り付きゼロのドラッグ制御）、風・空気抵抗ポップオーバー（プリセット6種・風速・風向・乱流・空気抵抗・風線表示）、**可変グリッドスナップ (`gridStep: 5..100px`, `localStorage` 保存, `#snap-popover` ＆ `_snapSizeToGrid`)**、演出品質切替（`normal / low / minimal`）、Undo/Redo・全選択・シーン JSON 保存／読込／ドラッグ＆ドロップ、地面基準グリッドスナップ、キャンバス上マウス回転ハンドル、**描画順 Z-Order (`zIndex` 最背/-1/Z:0/+1/最前 & Z順ヒットテスト & 空洞ファン中心選択フォールバック)**、**全スライダー連動の数値直接入力欄 (`_bindRangeWithNumberInput`)**、**個別干渉回避リンクツール (`noCollide`)**、**爆破 / 長押し引力・斥力カーソルフォースフィールド (`boomMode: 'blast' | 'attract' | 'repel'`)**、モーター速度拡張 (`-60..+60 rad/s`・**一発 `0` リセットボタン**)＆トルク (`0.1x..5.0x`)・**ブレーキ強度個別設定 (`separateBrakeTorque`, `brakeTorque: 0.1x..5.0x`)**、**駆動車両の大型化（既定 `1.5x`・`0.8x..2.5x` 調整）＆非走行（フリー車輪）モード (`carDriveMode: 'none'`)**、歯車の初期フリー軸 (`0`)＆中心固定切替（`軸ピン / 発電機付 / ボルト / 固定なし`）、軸ピン電動モーター、発電機の歯車中心自動スナップ、導線の軸ピン端子ぴったりスナップ (`_findWirePinTarget`, `port: 'pin'`)、6カテゴリツール（`操作・接続 / 素材 / 爆薬 / エネルギー・場 / ギミック / 電気・回路`）、範囲選択、お気に入り、事前設定バー、インスペクタ、ワンクリックキー録音、ライブ操縦 HUD 更新を担当。 |
| `src/serializer.js` | 完全可逆シーンシリアライザ／デシリアライザ（`serializeScene`, `deserializeScene`, `SCENE_FORMAT_VERSION = 1`）および最大 50 世代の Undo/Redo 履歴マネージャ（`HistoryManager`）。全剛体・電気パーツ・送風機（`fan`: `fanWidth`, `fanOpenBack`）・`zIndex`・`motorTorque`/`separateBrakeTorque`/`brakeTorque`・`customIgnoreIds`・複合パーツ・接続制約・導線リスト `wires`（`port: 'pin'` 含む）・環境風設定 `wind`・**ワールド境界設定 `worldBounds`（床/天井/左右壁・幅/高さ）**・個別衝突除外 `sbIgnore`・衝突レイヤー・物体内 2D 温度グリッド `tGrid`・SPH 流体粒子を欠損ゼロで往復復元。 |
| `src/entities.js` | 全剛体・ギミック・電気パーツ・**任意凹多角形エンジン（`simplifyFreehandPolygon`［RDP簡略化＋自己交差保護］・`decomposeConcavePolygon`［自前耳切り三角形分割＋Hertel-Mehlhorn 凸マージ］・`createFreehandPolygon`［木/鉄/氷/ガラス/固定壁対応の複合凸剛体＋滑らか外周 `localOutline`］）**・送風機・スラスター・長尺均等短節ロープ＆駆動ベルト・個別干渉回避リンクヘルパー・複合オブジェクト・接続制約のファクトリ関数群。加えてエンジン拡張フック＆共通ヘルパーを提供。 |
| `src/electric.js` | 電気・回路シミュレーションエンジン（`ElectricSystem`）。非物理垂れ下がり導線（`wires`: **距離無制限・伸び切れなし**）管理＆曲線ヒットテスト（リレー `IN/OUT`・軸ピン `port: 'pin'`・**発電機の真ん中 `(0,0)` スナップ**）、120Hz サブステップごとのトグル＆キー専用スイッチ単押しキー捕捉・電動ピストン（`pistonRod`）精密直動駆動・**発電機120Hz実トルク基準レンツ電磁ブレーキ（`_applyGeneratorLenz120Hz`：小歯車の低慣性 $R^4$ 悪用を防ぐエネルギー保存逆トルク）**、固定 60Hz の決定論的 2 パス回路ソルバ（Pass 1 外部電源＆負荷電圧降下付き発電機・Pass 2 蓄電池充放電分離＆モーター/発電機ループの熱力学第2法則収支決済［永久機関防止］・絶縁軸ピン端子 `port === 'pin'` → `sb.axleVoltage` 給電・本体直通電 `24V+` 金属/歯車過電流発熱・**`30V+` 露出金属導体間の空気絶縁破壊アーク放電 (`_stepArcDischarges`：定電圧電源/蓄電池筐体からの直接アーク禁止)**・感圧/キー専用スイッチ・方向性 `IN->OUT` リレー・32px 粗グリッド導電流体・帯電衝突スパーク・電気起爆・LED/電熱コイル `tGrid` ジュール発熱・電磁石力適用）を担当。 |
| `src/wind.js` | 風・空気抵抗・電動ファン物理エンジン（`WindSystem`）。環境風（風速・風向・滑らかな三角関数乱流）および送風機（`fan`: 風力上限 `4000`・ダクト幅 `sb.h === sb.fanWidth` 1:1 連動・既定の片面送風と `fanOpenBack: true` 時の前面100%＋ダクト内貫通加速＋背面50%吸引の双方向気流モデル・送風/吸引切替・ボルト取付動的ファンへの反作用推力）による風速場を定義し、120Hz の2回に1回（固定 60Hz）で剛体の面積・傾きに応じた **法線抗力＆薄翼揚力**（グライダー・パラシュート挙動）、歯車4点リムサンプリングによる **風力発電トルク**、SPH 流体粒子・VFX 炎/煙パーティクルへの風流しを計算。固定長プール（72本・ゼロ GC）の風線ストリーム描画を担当。 |
| `src/simulation.js` | 120Hz 固定タイムステップ物理拡張エンジン（`SandboxSimulation`）。衝突開始／継続イベント処理、`sb.electricControlled`＆`motorTorque` 対応のモーター軸／ブレーキ（絶縁軸ピン `sb.axleVoltage` 優先対応・`-60..+60 rad/s`・`0.1x..5.0x` 慣性負荷連動トルク）・長押しカーソルフォースフィールド（`applyCursorForceField`: 剛体＆SPH水の引力/斥力）・コンベア・スラスター・バーナー／冷却器・スポナー・重力特異点・**再帰2D光学レイトレースレーザー（`_traceLaserEmitter`: 鏡面反射・ハーフミラー50/50分岐・プリズム/ガラス/氷でのスネルの法則屈折＆全反射・白色レーザー7色虹分光・複合凹ガラス多角形内部シーム透過・光センサー受光/色フィルタ検知・低出力 `0.2x` 安全信号光対応）**、爆発・連鎖起爆、物体内 2D 熱拡散・非接触熱輻射＆上昇対流・燃焼・融解、破断制約チェック、および `electric.stepFrom120Hz()` / `water.stepFrom120Hz()` / `wind.stepFrom120Hz()` 呼び出しを担当。 |
| `src/water.js` | ゼロアロケーション 2D 多相 SPH 粒子流体エンジン（`WaterSystem`）。**5種の物理流体（`water` 水・`oil` 軽質可燃絶縁油・`magma` 高粘性高温マグマ・`acid` 強腐食電解質酸・`moltenMetal` 溶融金属）**の密度差による自動層分離（質量重み DDR＋非混和浮力交換）、油着火炎上＆連鎖延焼、マグマ水冷による火山岩（`rock`）凝固、酸のガラス/固定壁/光学品以外の腐食溶解、粒子ごとの個別温度 `p.temp`・帯電電圧 `p.voltage`、**可変上限 `setMaxParticles(limit)`（`Infinity` 上限なし対応・`_ensureHashCapacity` による `hashNext` 自動倍増拡張）**、および粒子選択・範囲選択・削除 API（`queryParticleAt`, `queryParticlesInRect`, `removeParticles`, 選択シアンリング描画）を統合管理。 |
| `src/renderer.js` | Canvas 2D カスタムレンダラ（`SandboxRenderer`）。カメラ変換、**6種ワールド外観テーマ（`WORLD_THEMES`: ダークラボ / 設計図CAD / ディープ宇宙［視差星空＆星雲］ / 青空＆草原［視差雲＆芝生］ / 夕暮れ［太陽グロー］ / ライトラボ）＆ 5種地面テクスチャ（スレート / 芝生 / 鉄板 / コンクリート / 月面）＆カスタム背景・地面色＆背景グリッド ON/OFF**、**マテリアル質感維持の物体カスタムカラー描画（`sb.customColor`＋`shadeHex`：木目・金属リベット・ステンドグラス・色付き氷・歯車・車体・ボール・壁・人形等すべて対応）**、地面 `floorY` 原点一致グリッド、可変ワールド境界（`_drawWorldBoundaries`）、`zIndex` ソート順描画、マルチ可視化オーバーレイ（温度サーモ・風場ベクトル・電圧マップ＆積み上げ凡例）、カメラ追従ターゲットレティクル、導線＆アーク放電＆マウス回転ハンドルギズモを担当。 |
| `src/vfx.js` | パーティクル・衝撃波リング・爆発発光・煙・炎・蒸気・熱ジェット・破片・電気アーク放電／スパークおよび視野内距離減衰カメラシェイク管理（`VFXSystem`）。視認性調整用の3段階演出品質 `fxLevel: 'normal' | 'low' | 'minimal'` を備える。 |
| `src/audio.js` | Web Audio API プロシージャル効果音シンセサイザ（`SoundEngine`）。外部音声ファイル無しで衝突音（素材別）、爆発音、ガラス／木材破砕、バネ／ピン装着、破断音、レーザー、スラスター、蒸気ジュッ音（`playSizzle`）、**溶融鉄の焼入れ＆鋳鉄インゴット凝固音（`playMetalSolidify`）**、**氷結結晶音（`playIceFreeze`）**、燃焼／冷却ジェット音、電気スパーク／漏電音（`playElectricZap`）を生成。**全ワールド効果音にカメラ距離・視野外・ズーム連動の音量＆ローパス減衰（`getSpatialProximity` / `_spatialOut`）**を適用（同時発音数上限・コンプレッサ保護付き）。 |
| `src/icons.js` | 絵文字ゼロ（Zero-Emoji）を徹底するための統一 `1.8px` ストローク SVG アイコン定義（`ICONS`、電気系＆風・送風機含む）。 |
| `src/presets.js` | 初期状態 `empty`（まっさら）および各種実験サンプルシーン（`fluid_lab`, `optics_lab`, `wind_lab`, `electric_lab`, `thermal_lab`, `rc_arena`, `water_wheel`, `domino_tnt`, `gear_factory`, `laser_fortress`, `ragdoll_park`）の構築ロジック。 |
| `TODO.md` | ユーザー向けロードマップ・実装済みチェックリスト・今後のアイデアメモ。 |
| `SPEC.md` | 本ドキュメント（AI・開発者向け技術仕様・不変条件リファレンス）。 |

---

## 2. 120Hz 物理ループの厳密な実行順序と依存関係

再生速度（`timeScale: 0.05x〜2.00x`）やフレームレート変動に一切依存せず、同じ高さからの落下ダメージや爆発・熱伝導が常に完全一致するよう、**物理刻み幅は常に `FIXED_HZ = 120`（`FIXED_DT = 1/120 s`, `FIXED_MS = 8.333... ms`）で固定**されている。

```text
requestAnimationFrame(_loop(now)) [src/main.js]
 ├── 1. FPS 計測 & 0.3s ごとの HUD / インスペクタ速度・温度ライブ表示同期
 ├── 2. 水ツール長押し時の連続注水 (water.spawnStream)
 ├── 3. VFX パーティクル更新 (vfx.update)
 ├── 4. 物理アキュムレータ更新 (実行中かつ hitstopTimer <= 0 の場合)
 │    accumulator += rawDt * timeScale
 │    while (accumulator >= FIXED_DT && steps < 12):   // 最大1フレーム12サブステップでスパイラル防止
 │     │
 │     ├── [Step A] Matter.Engine.update(engine, FIXED_MS)
 │     │     ├── 重力・外力による剛体 Verlet 速度・位置積分
 │     │     ├── Broadphase & Detector.canCollide フック
 │     │     │     ├── sbIgnore ペア除外（ピン／ボルト結合体や隣接ロープ節の自己衝突抑止）
 │     │     │     └── sbLayerMask ビット積判定（共通衝突レイヤー A/B/C/D を持たない組を除外）
 │     │     ├── Narrowphase & Collision.collides フック
 │     │     │     └── circleRadius を持つ剛体（ボール・鉄球・車輪・爆弾等）を解析的真円で厳密判定
 │     │     ├── Constraint ソルバ反復（positionIterations: 10, velocityIterations: 8）
 │     │     ├── collisionStart イベント発火 -> sim._handleCollisionStart(pair)
 │     │     │     ├── 法線相対速度 normalSpeed (60Hz換算正規化) 算出
 │     │     │     ├── 消滅ブロック (void)・バウンサー (bouncer)・感圧地雷 (mine) 即時反応
 │     │     │     └── 衝撃音・火花・決定論的衝突ダメージ (damageBody -> shatterBody / igniteExplosive)
 │     │     └── collisionActive イベント発火 -> sim._handleCollisionActive(pair)
 │     │           ├── 消滅ブロック・コンベア搬送速度付与 (_applyConveyor)
 │     │           └── 接触点における局所セル間のエネルギー保存熱伝導 & 燃焼接触延焼 (_conductHeatPair)
 │     │
 │     └── [Step B] sim.update(FIXED_DT) [src/simulation.js]
 │           ├── B-1. 相転移生成直後の猶予フレーム速度キャップ (spawnGraceSteps > 0 の剛体を <= 240px/s に制限)
 │           ├── B-2. 全剛体逆順ループ:
 │           │     ├── 地雷起動タイマー・バウンサー/消滅ブロック発光減衰
 │           │     ├── コンベア有効速度更新（キー操作対応）
 │           │     ├── 軸モーター駆動 & 軸ブレーキ（hasActiveAxleConstraint 検証付き・外れた車輪の空転防止）
 │           │     ├── スラスター推進力 (Body.applyForce)・噴射VFX/SFX・水ジェットウォッシュ・排気熱コーン
 │           │     ├── 熱源／冷却器 (_updateThermalEmitter):
 │           │     │     ├── 本体温度の滑らかな加熱／冷却
 │           │     │     ├── コーン内剛体の局所セル加熱／冷却 (_applyConeThermal)
 │           │     │     └── コーン内流体粒子の加熱（100°C沸騰へ）／冷却（<=-4°C 局所クラスタ氷結＋相転移安定化）
 │           │     ├── 爆薬のリモコン起爆判定 (justPressedKeys) & 導火線カウントダウン -> detonate()
 │           │     ├── スポナー射出（母体速度継承・動的スポナーは銃口オフセット 48px で自爆回避）
 │           │     ├── 重力特異点吸引／反発 (_updateBlackHole)
 │           │     ├── レーザー照射 (_updateLaser: sbIgnore / 同一負グループ除外・局所セル集中加熱・焼灼ダメージ)
 │           │     ├── 剛体ごとの熱シミュレーション (_updateBodyThermal):
 │           │     │     ├── 物体内 2D 温度グリッド熱拡散 (_diffuseBodyGrid, ゼロGC tBuf 使用)
 │           │     │     ├── 最高温セル基準の自然発火 (木材 >=260°C) & 爆薬熱暴走 (>=210°C)
 │           │     │     ├── 表面積／熱容量比 (surfaceCoolRate) に基づくサイズ別大気放熱
 │           │     │     ├── 燃焼セル局所発熱・炎VFX・燃料消費・燃え尽き炭化破砕
 │           │     │     ├── 非接触の熱輻射 & 上昇気流対流 (_radiateHeatFromBody)
 │           │     │     ├── 氷の融解 (>0°C: 潜熱吸収・段階縮小・2°C 実SPH水粒子滴下)
 │           │     │     ├── 金属の融解 (>=1280°C: 潜熱吸収・段階縮小・1330°C+ 溶融金属SPH粒子滴下)
 │           │     │     └── ガラスの熱衝撃破砕 (maxTemp > 720°C または 内部温度差 > 420°C)
 │           │     └── マップ外落下オブジェクトの安全削除 (y > 4000 || |x| > 98000)
 │           ├── B-3. 電気・回路ステップ (electric.stepFrom120Hz(this, dt)) [src/electric.js]:
 │           │     ├── [毎 120Hz] トグルスイッチの単押しキー判定 (justPressedKeys) & 電動ピストン直動制御 (_updatePistons)
 │           │     └── [2サブステップに1回 = 固定 60Hz] 回路グラフ＆流体導電ソルバ (_step60Hz):
 │           │           ├── 削除済み端点の導線掃除（距離での自動断線なし）＆負荷電圧降下付き発電機 RPM 電圧算出＆感圧スイッチ検知（剛体＋水3粒以上）
 │           │           ├── 導電接触＋導線＋方向性リレー (IN->OUT) による多電源 BFS 電圧伝播
 │           │           ├── 32px 粗グリッド水／溶融金属フラッドフィル導電・漏電スパーク・水ジュール加熱・水中物体への再導電
 │           │           ├── 遅延/クロックリレー状態遷移・電気起爆 TNT/爆弾・LED/電熱コイル `tGrid` 加熱・24V+ 金属過電流発熱・電磁石力適用
 │           ├── B-4. エッジトリガーキー消費 (justPressedKeys.clear())
 │           ├── B-5. 破断可能制約（ピン・ボルト・バネ・ロープ・ベルト）の伸び判定と切断 (_updateBreakableConstraints)
 │           ├── B-6. 2D SPH 流体ステップ (water.stepFrom120Hz(floorY)) — 2サブステップに1回 = 固定 60Hz 実行:
 │           │     ├── 1. 重力 & 重力特異点外力
 │           │     ├── 2. ゼロアロケーション空間ハッシュ構築 (hashHead / hashNext)
 │           │     ├── 3. 流体間粘性インパルス（溶融金属は高粘性）& 流体粒子間の熱伝導
 │           │     ├── 4. 位置予測 (px, py 保存 -> x, y 更新)
 │           │     ├── 5. Double Density Relaxation (DDR 圧力・近傍圧力位置補正)
 │           │     ├── 6. 地面・剛体衝突解決 (_resolveRigidCollisions):
 │           │     │     ├── 消滅ブロック吸収・バウンサー跳ね上げ・コンベア搬送
 │           │     │     ├── 床と剛体底面に挟まれた粒子の横逃がし（油圧ジャッキ暴発防止）
 │           │     │     ├── 流体粒子 ⇔ 剛体局所セル間のエネルギー保存熱交換 & 100°C 潜熱沸騰
 │           │     │     ├── 剛体ごとの流体反力インパルス集計・上限キャップ適用 (Body.setVelocity 1回/剛体)
 │           │     │     └── アルキメデス浮力 & 水中減衰
 │           │     ├── 7. Verlet 速度導出・粒子放熱・100°C 到達水粒子の蒸気化
 │           │     └── 8. 960°C 未満に冷えた溶融金属クラスタの再凝固（固体鉄生成＋相転移安定化）
 │           ├── B-7. 風・空気抵抗・送風機ステップ (wind.stepFrom120Hz(this, dt)) [src/wind.js]:
 │           │     ├── [毎 120Hz] 作動中の送風機収集・ブレード回転・動的ボルト取付ファンへの反作用推力
 │           │     └── [2サブステップに1回 = 固定 60Hz] 面積/向き別空力（抗力＋薄翼揚力）・歯車4点リム風力トルク・SPH水＆VFX炎/煙の風流し
 │           └── B-8. 流体ステップ後の猶予フレーム速度再キャップ (spawnGraceSteps > 0 の剛体を保護)
 │
 ├── 5. 一時停止中はレーザープレビューのみ再計算 (sim.computeLaserPreview)
 └── 6. 画面描画 (renderer.render(rawDt, uiState)) [src/renderer.js]
```

---

## 3. 主要データ構造とプロパティ一覧

### 3.1 剛体メタデータ `body.sb` および `body.collisionFilter`

すべてのサンドボックス剛体は `tagBody(body, meta)` を通じて生成され、`body.sb` に以下のプロパティを持つ。複合剛体（歯車・ベルト節など `body.parts.length > 1`）の子パーツには `part.sbParent = body` が設定され、常にルート剛体へ解決される。

| プロパティ | 型 | 説明 |
| :--- | :--- | :--- |
| `id` | `number` | 一意の連番エンティティ ID (`genId()`)。 |
| `kind` | `string` | `'wood' \| 'rock' \| 'ice' \| 'metal' \| 'glass' \| 'polygon' \| 'domino' \| 'ball' \| 'metalBall' \| 'tnt' \| 'bomb' \| 'mine' \| 'wall' \| 'bouncer' \| 'conveyor' \| 'gear' \| 'beltLink' \| 'ropeLink' \| 'laser' \| 'mirror' \| 'prism' \| 'photoSensor' \| 'thermal' \| 'spawner' \| 'thruster' \| 'void' \| 'blackhole' \| 'battery' \| 'switch' \| 'relay' \| 'electromagnet' \| 'piston' \| 'pistonHead' \| 'lamp' \| 'meter' \| 'fan' \| 'ragdollPart' \| 'carBody' \| 'wheel' \| 'ground'` |
| `label` | `string` | インスペクタ・トースト用の日本語表示名。 |
| `material` | `string` | `'wood' \| 'ice' \| 'metal' \| 'gear' \| 'glass' \| 'stone' \| 'rubber'`（効果音・熱物性テーブルのキー）。 |
| `w`, `h`, `radius` | `number?` | 矩形の幅・高さ、または円形オブジェクトの半径（px）。 |
| `groupId`, `groupName` | `number?`, `string?` | グループ ID と名称。同一 `groupId` の物体はワンクリックで一括選択（再クリックで個別パーツへドリルダウン）。 |
| `zIndex`, `customColor`, `polyMaterial`, `localMinX`, `localMinY`, `localOutline` | `number`, `string?`, `string?`, `number?`, `number?`, `Array<{x,y}>?` | 描画順、任意 HEX 外観色、および `kind === 'polygon'` 時の素材種別（`'wood' \| 'metal' \| 'ice' \| 'glass' \| 'wall'`）・ローカル外接矩形オフセット（重心と外接矩形中心が異なる非対称多角形でテクスチャや 2D 温度グリッドが端で途切れないよう厳密同期）・重心基準外周輪郭座標列（シームレス描画・サーモクリップ・複製・JSON/Undo 復元用、保存時はディープクローン）。 |
| `layerMask` | `number` | 4bit 衝突レイヤーマスク（`A=1, B=2, C=4, D=8`、通常物体初期値 `0b0001`、地面 `0b1111`）。`setBodyLayerMask()` で `collisionFilter.sbLayerMask` と同期。 |
| `customIgnoreIds` | `number[]?` | ユーザーが `干渉回避` ツールで明示的に結んだ不可視・無限長の個別干渉回避相手 `sb.id` 配列。ピン/ボルト解除時にも自動解除されず、再ドラッグ・インスペクタ「全解除」・相手削除時のみクリーンアップされる。 |
| `destructible` | `boolean` | 衝撃・爆風・レーザーで破壊可能か。 |
| `hp`, `maxHp` | `number` | 現在耐久値と最大耐久値。 |
| `explosive`, `_ignited`, `fuseTimer`, `maxFuse`, `blastPower`, `blastRadius`, `blastImpulse` | 各種 | 爆薬系（`tnt`, `bomb`, `mine`）の起爆フラグ、残り秒数、独立した威力倍率と爆風半径。 |
| `motorRadPerSec`, `motorTorque`, `separateBrakeTorque`, `brakeTorque`, `motorBrake` | `number`, `number`, `boolean`, `number`, `boolean` | 軸モーター目標角速度（`-60..+60 rad/s`）、モータートルク倍率（`0.1x..5.0x`、既定 `1.0`）、ブレーキ強度個別設定 ON/OFF、個別ブレーキ強度（`0.1x..5.0x`）、および軸ブレーキ ON/OFF。 |
| `keyForward`, `keyReverse`, `keyBrake`, `keyActivate` | `string` | `KeyboardEvent.code` 形式（例: `'ArrowRight'`, `'KeyW'`）のキーバインド。未設定は `''`。 |
| `isFiring` | `boolean` | スラスター・レーザー・熱源・重力特異点の現在フレーム作動状態。 |
| `baseDensity` | `number` | `Static` 化で `body.density` が `Infinity` になっても保持される本来の有限密度。 |
| `temp`, `minTemp`, `maxTemp` | `number` | 全セルの平均温度・最低温度・最高温度（°C）。環境温度 `AMBIENT_TEMP = 20`。 |
| `tNx`, `tNy`, `tCellW`, `tCellH` | `number` | 物体内 2D 温度グリッドの分割数（各軸 `1〜18`、約 `24px` ピッチ最大 `432×432px` 維持）および 1セルの物理幅・高さ（px）。 |
| `tGrid`, `tBuf` | `Float32Array` | 長さ `tNx * tNy` の局所セル温度配列と、熱拡散計算用のゼロ GC スクラッチ配列。 |
| `conductivity`, `specificHeat` | `number` | 熱伝導率と比熱。 |
| `thermalMass`, `tCellThermalMass` | `number` | 物体の総熱容量（`Area * baseDensity * specificHeat`）および 1セルあたり熱容量。 |
| `surfaceCoolRate` | `number` | 周囲長／熱容量比から算出されるサイズ依存の大気放熱係数（大質量金属ほど冷めにくい）。 |
| `flammable`, `ignitionTemp`, `burning`, `burnFuel` | 各種 | 可燃フラグ、発火温度（木材 `260°C` / 爆薬 `210°C`）、燃焼中フラグ、残り燃料（`1.0 -> 0.0`）。 |
| `meltTemp`, `meltProgress`, `meltDropAccum` | `number` | 融点（氷 `0°C` / 金属 `1280°C`）、融解進行度（`0..1`）、流体粒子生成アキュムレータ。 |
| `spawnGraceSteps` | `number?` | 流体からの相転移（氷結・再凝固）直後のインパルス・速度暴発抑止猶予ステップ数。 |
| `conductive`, `voltage`, `axleVoltage`, `electricControlled` | `boolean`, `number`, `number`, `boolean` | 導電性、本体導体への印加電圧（V）、**絶縁軸ピン端子 (`port === 'pin'`) 専用のモーター印加電圧（V）**、およびギミック（歯車・車輪・コンベア・レーザー・熱源・スポナー・スラスター・特異点・送風機）の「通電時のみ作動」フラグ。 |
| 電気・風・光学・計器・軸ロック固有プロパティ | 各種 | `lockX`, `lockY`, `lockAngle`, `lockAnchorX`, `lockAnchorY`, `lockAnchorAngle` (X/Y/回転の個別空間ロック) / `meter`: `meterMode ('voltage'\|'altitude'\|'angle'\|'speed'\|'rpm'\|'temp')` (デジタル計測表示器) / `laser`: `laserColor ('red'\|'white'\|'amber'\|'green'\|'cyan'\|'blue'\|'violet')`, `laserPower` (`0.2..3.0`) / `mirror`: `mirrorMode ('mirror'\|'splitter')`, `reflectivity` (`0.1..1.0`) / `prism`: `prismSize`, `refractiveIndex` (`1.1..2.4`), `dispersion` (`0..2.0`), `prismGlow` / `photoSensor`: `sensorTrigger ('lit'\|'blocked')`, `sensorFilter ('any'\|色キー)`, `voltageOut` (`6..72V`), `sensorLit`, `sensorActiveOut`, `sensorHitColor` / `battery`: `powerMode ('battery'\|'storage'\|'generator')`, `voltageOut` (`6..72V`), `powerOn`, `generatedVoltage`, `genLoadResist`, `genLoad`, `charge`, `chargeCapacity`, `chargeState`, `chargeRate` / `switch`: `switchMode ('pressure'\|'toggle'\|'key')`, `keyActionMode ('toggle'\|'push')`, `pushPolarity ('make'\|'break')`, `switchOn`, `toggleCooldown` / `relay`: `relayMode`, `relayDelay`, `relayTimer`, `relayInputV`, `relayOutputV`, `relayOutputOn` / `electromagnet`: `magnetMode`, `magnetPower`, `magnetRange` / `piston`: `pistonStroke`（本体長 `w = computePistonBaseLength(stroke)` と1:1連動）, `pistonSpeed`, `pistonExt` / `lamp`: `lampMode ('led'\|'heater')`, `lampColor`, `litLevel` / `fan`: `fanMode ('blow'\|'suck')`, `fanPower` (`150..4000`), `fanRange`, `fanWidth` (`=== h`), `fanOpenBack` (真の2本枠空洞ダクト＋裏側吸引 ON/OFF), `fanActive`, `bladePhase` / `thruster`: `thrusterScale` (`0.5..3.0`), `selfHeat` (`boolean`)。 |
| `_removed` | `boolean?` | `removeBodySafely()` 済みフラグ（二重削除・参照残りを防止）。 |

**`body.collisionFilter` 拡張プロパティ:**
- `sbBodyId: number` — `body.sb.id` と同一。
- `sbIgnore: Set<number>` — 衝突を除外する相手 `sbBodyId` の集合（ピン・ボルト結合ペア、隣接ロープ／ベルト節）。
- `sbLayerMask: number` — `(filterA.sbLayerMask & filterB.sbLayerMask) === 0` のペアは衝突しない。

### 3.2 接続制約メタデータ `constraint.sb`

| `kind` | 構造・特徴 | 主なプロパティ |
| :--- | :--- | :--- |
| `'spring'` | 伸縮バネ | `breakable: boolean`, `breakStretch: number` (px), `graceSteps: number` |
| `'rope'` | 直線ワイヤー | `breakable: boolean`, `breakStretch: number` (px), `graceSteps: number` |
| `'pin'` | 回転自由な軸ピン | `breakable: boolean`, `breakStretch: number` (`0.2〜10.0`), `graceSteps: number` |
| `'bolt'` / `'boltAux'` | 回転ロック固定ボルト（`±20px` の2本ペア制約） | 主制約 `'bolt'` が `companion` に副制約 `'boltAux'` を保持（削除・破断時は両方同時削除）。 |
| `'chainLink'` | 多関節物理ロープの節間ジョイント | `breakable`, `breakStretch`, `graceSteps` |
| `'beltLink'` | タイミング／フラットベルトの節間ジョイント | `breakable`, `breakStretch`, `graceSteps` |
| `'pistonRod'` | 電動ピストン本体とヘッドを結ぶガイドマーカー制約 | `breakable: false`。実際の滑らかな直動押し出し・軸整列は `ElectricSystem._updatePistons` が毎 120Hz で制御。削除時は `removeBodySafely` が本体・ヘッド両方と導線を連動削除。 |
| `'joint'` / `'suspension'` | ラグドール関節・車両サスペンション | 内部構造用（直接クリック選択対象外）。 |

### 3.3 SPH 流体粒子 `water.particles[i]`

| プロパティ | 型 | 説明 |
| :--- | :--- | :--- |
| `x`, `y` | `number` | 現在ワールド座標（px）。 |
| `px`, `py` | `number` | 直前 60Hz ステップ座標（Verlet 速度導出用）。 |
| `vx`, `vy` | `number` | 速度（px/s）。最大 `MAX_SPEED = 1450` にクランプ。 |
| `r` | `number` | 粒子半径（水は `6` px 統一、溶融金属 `7.5` px）。 |
| `rho`, `rhoNear` | `number` | DDR 密度・近傍密度。 |
| `type` | `'water' \| 'moltenMetal' \| 'oil' \| 'magma' \| 'acid'` | 流体種別（相対密度：`oil 0.72` ＜ `water 1.00` ＜ `acid 1.18` ＜ `magma 1.85` ＜ `moltenMetal 2.65`）。 |
| `temp` | `number` | 粒子ごとの個別温度（°C）。水は `>= 100°C` で蒸気化・`<= -4°C` で氷結、油は `>= 180°C` で着火炎上（`burning`, `fuel`）、酸は `>= 110°C` で蒸発・腐食反応で `acidPotency` 消費、マグマは `< 720°C` で火山岩 `rock` へ凝固、溶融金属は `< 960°C` で固体鉄へ再凝固。 |
| `voltage` | `number?` | 電気ソルバにより設定される導電性流体粒子の帯電電圧（V）。`oil` は絶縁体（`0V`）、`acid` は強電解質（減衰 `0.94`）、`water`（`0.89`）・`magma`（`0.92`）・`moltenMetal`（`0.97`）は通電し、`>= 6V` で帯電シマー描画。 |

### 3.4 シーン JSON スキーマ (`SCENE_FORMAT_VERSION = 1`) & `HistoryManager`

`serializeScene(engine, water, meta)` が生成するスナップショット（Undo/Redo スタック要素および保存 `.json` 共通フォーマット）：

| トップレベルキー | 型 | 内容 |
| :--- | :--- | :--- |
| `app`, `version`, `timestamp` | `string`, `number`, `number` | `'KINETIC_LAB_2D'`, `1`, 保存時刻ミリ秒。 |
| `gravity` | `{ x: number, y: number }` | ワールド重力ベクトル。 |
| `wind` | `{ speed, angleDeg, turbulence, airDragEnabled, airDragStrength, showWindLines } \| null` | 環境風・空気抵抗設定（旧スナップショット未定義時は無風デフォルトへ後方互換復元）。 |
| `worldBounds` | `{ floor, ceiling, leftWall, rightWall, boxWidth, boxHeight } \| null` | ワールド境界設定（旧スナップショット未定義時は既定の「オープン地面」へ後方互換復元）。 |
| `worldTheme` | `{ preset, groundStyle, showGrid, customBg, customGround } \| null` | 背景・地面の見た目テーマ設定（`localStorage` 永続化＋JSON 保存/復元対応）。 |
| `camera` | `{ x: number, y: number, zoom: number } \| null` | 視点座標とズーム倍率（JSON ファイル読込時は視点も復元、Undo/Redo 時はユーザーの現在視点を維持）。 |
| `bodies` | `Array<BodySnapshot>` | `ground` / 境界を除く全剛体の `{ id, kind, x, y, angle, vx, vy, omega, isStatic, isSensor, friction, frictionAir, restitution, density, cfGroup, ignoreIds, sb }`。`sb.tGrid` は数値配列、`hp`/`maxHp` の無限大は `null` として格納。 |
| `constraints` | `Array<ConstraintSnapshot>` | 全 `c.sb` 制約の `{ bodyAId, pointA, bodyBId, pointB, stiffness, damping, length, companionIdx, sb }`。 |
| `fluids` | `Array<[x, y, vx, vy, r, typeCode, temp, ...opt]>` | 全 SPH 流体粒子のコンパクトタプル配列（`typeCode`: `0=water`, `1=moltenMetal`, `2=oil`, `3=magma`, `4=acid`、油の燃焼/残燃料・酸の残効力も任意保存、旧 7 要素形式と完全後方互換）。 |
| `wires` | `Array<WireSnapshot>` | 全導線の `{ bodyAId, localA, portA, bodyBId, localB, portB, maxLen }` 配列（旧スナップショット未定義時は空として後方互換復元）。 |

### 3.5 電気導線オブジェクト `electric.wires[i]`

| プロパティ | 型 | 説明 |
| :--- | :--- | :--- |
| `id` | `number` | 一意の導線 ID。 |
| `bodyA`, `bodyB` | `Matter.Body` | 両端の接続剛体（非物理・垂れ下がり 2 次ベジェ描画）。 |
| `localA`, `localB` | `{ x: number, y: number }` | 各剛体のローカル座標系での端子位置（回転・移動に追従）。 |
| `portA`, `portB` | `'any' \| 'in' \| 'out' \| 'pin'` | 端子種別。リレー接続時は左端 `'in'`・右端 `'out'` にスナップ、軸ピンへのスナップ接続時は `'pin'`（絶縁モーター端子：本体導体を通電・過電流発熱させず `sb.axleVoltage` へ直接給電）。 |
| `maxLen` | `number` | 旧バージョン互換メタデータ（距離による自動断線は行わず無限伸縮）。 |
| `voltage`, `active` | `number`, `boolean` | 現在ステップで導線に印加されている電圧（V）と通電表示状態（`>= 2.5V`）。 |

---

## 4. 絶対に守るべき設計上の制約・地雷ポイント

### 4.1 120Hz 決定論と速度スケーリング (`STEP_SCALE`)
- `Engine.update` には**必ず固定値 `FIXED_MS` (`1000 / 120`)** を渡すこと。可変 `dt` や `dt * timeScale` を `Engine.update` に直接渡してはならない（再生速度で落下ダメージやバネ挙動が変わるバグの原因となる）。
- Matter.js の `body.velocity` は「1ステップ（1/120秒）あたりの移動 px」である。60Hz 基準の速度定数を設定する際は `STEP_SCALE` (`60 / 120 = 0.5`) を掛け、px/s へ変換する際は `FIXED_HZ` (`120`) を掛けること。

### 4.2 Matter.js `Constraint` オフセットの非逆回転ルール
- `Constraint.create({ bodyA, pointA })` の `pointA` / `pointB` はローカル回転座標ではなく**「現在の `body.position` からのワールド軸オフセット（`worldPt - body.position`）」**を渡す仕様である（Matter.js 側が毎ステップ角度差分だけ回転させる）。生成時に `-body.angle` で逆回転させると回転箱への接続位置がズレるため、必ず `toBodyWorldOffset(body, worldPt)` を使うこと。
- 制約の描画・破断距離計算には必ず `Constraint.pointAWorld(c)` / `Constraint.pointBWorld(c)` を使うこと。

### 4.3 `Static <-> Dynamic` 変換時の `Infinity` 汚染防止
- `isStatic: true` で初期生成された剛体（スポナー、レーザー、熱源、固定壁、Static ON で描いたブロック等）は `mass = Infinity, inertia = Infinity, density = Infinity, _original = null` となっている。
- これに素の `Matter.Body.setStatic(body, false)` を呼ぶと `mass: Infinity` のまま動的化され、`0 * Infinity = NaN` で物理ソルバが即座に破綻する。**必ず `setBodyStaticSafe(body, isStatic)` を経由させること**（内部でローカル頂点から正確な有限質量と慣性モーメント `Vertices.inertia(localVerts, mass) * 4` を再構築する）。
- また `duplicateBody()` でも `body.density` が `Infinity` の場合にそのまま渡さないよう `Number.isFinite(body.density)` ガードを維持すること。

### 4.4 ゼロアロケーション SPH 流体ルール
- `src/water.js` の `update()` ループ内では、毎フレームの配列／オブジェクト新規生成を極力避け、事前確保済みの `Int32Array` / `Float32Array`（`hashHead`, `hashNext`, `nbIdx`, `nbNx`, `nbNy`, `nbQ`）を再利用すること。
- `this.maxParticles`（既定 `12000`、`setMaxParticles()` で `500〜200,000` または `Infinity` 上限なしへ可変、`localStorage` 保存）を超過する際は、上限到達時に新規スポーンをスキップするだけで**既存の水粒子を勝手に古い順削除（リサイクル）してはならない**（「水出しすぎると一部消える」現象の防止）。また `particles.length > hashNext.length` になった瞬間のみ `_ensureHashCapacity()` で `Int32Array` を倍増再確保し、通常ステップのゼロアロケーションを維持すること。
- 配列から粒子を `splice` 削除した後のループでは、キャッシュした旧要素数 `n` ではなく必ず最新の `particles.length` を参照すること。

### 4.5 流体 ⇔ 剛体 相転移（氷結・溶融金属凝固）の暴発防止 5 原則
柔らかい SPH 流体粒子が硬い剛体（氷キューブ・凝固鉄インゴット）へ変化する際、座標重なりによる発砲（超高速射出）を防ぐため以下の5層防御を**すべて維持**すること：
1. **空間局所クラスタリング**：コーン全体から離れた粒子を平均座標にしてはならない。必ずシード粒子から半径 `26〜32px` 以内の近傍粒子のみをクラスタ化して重心に生成すること。
2. **反復めり込み解消 (`stabilizePhaseSpawnedBody`)**：動的剛体との解消を先に行い、**静的壁・床との解消を各反復の最後に実行**して薄い容器壁の貫通を防ぐこと。横方向に挟まれた場合は上方の自由表面へ段階リフトし、さらに隣接する動的剛体にも一時的な `spawnGraceSteps` を付与する。
   - **地雷注意**：`Matter.Collision.collides(a, b)` は分離軸の所有側によって戻り値の `col.bodyA` / `col.bodyB` を内部で入れ替える場合がある。押し出し方向を決める際は必ず `(newBody.position - other.position) · col.normal` の符号で外向きを判定すること。
3. **Verlet 速度ゼロの流体退避 (`evacuateParticlesFromBody`)**：新剛体と重なった周囲の流体粒子を外へ押し出す際、**`p.x, p.y` と同時に `p.px, p.py` にも同じ移動量を加算**し、`(x - px) / dt` による `900px/s` の擬似水弾化を防ぐこと。また横押し出し先が静的壁に入る場合は剛体上端（自由表面）へ逃がすこと。
4. **床挟み粒子の横逃がし＆剛体ごとの流体反力上限キャップ**：剛体底面と地面の間に粒子が挟まれた際（`pinchedAgainstFloor`）は粒子を左右へ逃がし、上向き油圧ジャッキ反力をゼロにすること。また流体→剛体の速度変化 `sumDvX, sumDvY` は粒子ごとに `Body.setVelocity` せず、**1剛体につき1ステップあたり1回・上限キャップ付きで適用**すること。
5. **前後猶予キャップ (`spawnGraceSteps`)**：生成直後の約24ステップは `sim.update` の冒頭（`Engine.update` 直後）と末尾（`water.stepFrom120Hz` 直後）の両方で速度・角速度を穏やかにクランプすること。

### 4.6 解析的真円衝突とスケーリング同期
- 円形剛体（`ball`, `metalBall`, `wheel`, `bomb`, ラグドール頭部）は `body.circleRadius` により解析的真円衝突フックが適用され、高速回転時も多角形頂点ガタつき `0.000px` を保証している。
- 融解などで円形剛体に `Body.scale(body, f, f)` を適用する際は、`sb.radius` と `body.circleRadius` が二重縮小または不整合にならないよう注意すること（Matter.js の `Body.scale` は内部で `body.circleRadius` を自動スケールする）。

### 4.7 熱グリッド (`tGrid`) のエネルギー保存と CFL 安定条件
- 物体への局所加熱・冷却は直接 `sb.temp` だけを書き換えず、必ず `addHeatAtWorld(body, wx, wy, heatJoules)`（または全体均一設定時は `setBodyUniformTemp(body, temp)`）を使い、`tGrid` と統計値（`temp`, `minTemp`, `maxTemp`）の整合性を保つこと。
- `_diffuseBodyGrid` は物理セル幅 `tCellW`, `tCellH` に応じた異方性 2D フーリエ拡散 `(24 / cellW)²`, `(24 / cellH)²` を計算し、2 次元陽解法の数値発散を防ぐため **必ず `alphaX + alphaY <= 0.42`（`< 0.50`）の CFL 安定条件でクランプ**すること（大型鉄板でも加熱箇所が局所赤熱し、物理的に正確な速度 `px²/s` で周囲へ伝わる）。また `_applyConeThermal` はセル面積比 `Math.min(3.6, cellArea / 576)` で火炎受熱をスケーリングして大型ブロックのサイズ不変な局所加熱を保つこと。
- 非可燃の高温金属に `spawnFire()`（炎パーティクル）を出してはならない（金属は黒体赤熱発光と `1280°C` 以上の溶融金属流体化のみで表現する）。

### 4.8 UI・アセット・キャッシュバスター規約
- **絵文字禁止（Zero-Emoji）**：HTML / Canvas / トースト / ラベルのすべてにおいて Unicode 絵文字を一切使用せず、`src/icons.js` のベクター SVG または図形描画を使用すること。
- **初期状態**：起動時は必ず `empty`（まっさらな新規キャンバス）で開始し、右上 HUD は **`FPS` と `物体` の2項目のみ**とすること。
- **ショートカット競合保護**：`Ctrl` / `Cmd` 修飾キー付きグローバル操作（`Ctrl+Z`, `Ctrl+Y`, `Ctrl+Shift+Z`, `Ctrl+S`, `Ctrl+O`, `Ctrl+A`）を最優先で処理した上で、シミュレーション実行中（`!this.paused`）は、`sim.getBoundKeySummary()` に登録されている単キー操縦バインド（例: `WASD` や矢印キー）を単キーエディタショートカット（`D`, `R`, `V`, `G`, `T`, `E`, `1-6`, `Space` 等）より先に捕捉してギミック操作へ優先ルーティングすること。
- **ES Module キャッシュバスター**：JS または CSS を更新した際は、`index.html` 内の `style.css?v=N`、`importmap` 内の全モジュール `?v=N`、および `src/main.js?v=N` のバージョン番号（現在 `?v=38`）を必ず同時にインクリメントすること。
- **カメラ追従方式＆相対ドラッグ (`followMode`, `followOffset`)**：`followMode: 'exact' | 'smooth'`（`localStorage` 保存、既定 `'exact'`）を切り替え可能とし、追従中の空白パン／ホイールズームは追従を解除せず `followOffset` を相対更新すること（`resetFollowOffset()` または `#btn-follow-center` で `(0, 0)` へ復帰、追従解除は `F` キーまたは `#btn-follow-stop` / 対象消滅時のみ）。
- **液体上限なしモードの警告義務**：設定画面（`#settings-modal`）から `上限なし` を選択する際は、直接 `setFluidCap(Infinity)` を実行せず、必ず `#unlimited-fluid-modal` の警告確認ダイアログを経由させること。

### 4.9 シーン直列化・Undo/Redo の不変条件（地雷ポイント）
- **`Infinity` の JSON `null` 化対策**：`JSON.stringify` は `Infinity` を `null` に変換する。復元時に `Number(null) === 0` と誤認すると非破壊剛体（`hp: Infinity`）が即座に耐久 0 で粉砕されるため、`maxHp: null` / `hp: null` は必ず `Infinity` へ戻し、`density` も `Static` 時の `Infinity` ではなく有限の `sb.baseDensity` を保存すること。
- **回転済み剛体への制約オフセット復元順序**：Matter.js の `c.pointA` / `c.pointB` は現在角度におけるワールド軸オフセットであるため、デシリアライズ時は **① `angle: 0` で剛体を生成 → ② `Body.setAngle(body, snap.angle)` で回転適用 → ③ `setBodyStaticSafe(body, snap.isStatic)` → ④ 保存された `pointA, pointB` をそのまま `Constraint.create` に渡す** 順序を厳守すること（`< 0.0001px` 精度で接続位置が完全一致する）。
- **歯車の二重ピン防止 (`skipPin: true`) & ボルト副制約ペア再結合 (`companionIdx`)**：`createGear` は通常ワールド固定ピンを自動生成するため、復元時は必ず `{ skipPin: true }` を渡して制約リスト側からのみピンを復元すること。また固定ボルトの主制約 `'bolt'` と副制約 `'boltAux'` の `sb.companion` 双方向リンクは `companionIdx` で復元すること。
- **ID カウンタ追い越し & 負の衝突グループ再採番**：復元完了時に必ず `ensureCountersAbove(maxEntityId, maxGroupId)` を呼んで以後の新規生成 ID 重複を防ぎ、車両やラグドール用の負の `collisionFilter.group` は `Body.nextGroup(true)` で一意な負グループへ再マップすること。
- **1 操作 = 1 Undo チェックポイント原則**：連続注水・右クリック連続消去・インスペクタや重力スライダーのドラッグ・一時停止中のドラッグ移動・マウス回転ハンドルのドラッグでは毎フレーム履歴を積まず、**変更開始直前の 1 スナップショットのみ**を記録すること（未移動の単クリック選択や空振り右クリックでは履歴を積まない）。また一時停止中に編集（`editedWhilePaused = true`）してから再生を再開する瞬間に自動で実行前チェックポイントを 1 つ積み、爆発・崩壊後も `Ctrl+Z` 一発で再生直前の設計状態へ巻き戻せるように維持すること。

### 4.10 グリッド原点・制約追従回転・歯車取付の不変条件
- **地面基準グリッドとエッジスナップの一致**：背景グリッドの Y 原点は常に `floorY`（`ARENA_H - 28 = 792`）へ固定し、`y = floorY - k * minor`（`y <= floorY`）で描画して地面へのめり込みをゼロとする。`_snapPt()` も同一原点を用い、矩形の移動時は中心ではなく左下エッジ（`minX, maxY`）をグリッド交点へ揃える `_snapBodyTargetPos()` / `_snapGroupTargetPos()` を通すこと（奇数倍サイズ `75×50` でも背景グリッド線と完全一致し、地面上に `0.0px` で接地する）。
- **制約付き剛体の安全回転**：`Matter.Body.setAngle()` は `anglePrev` も同時更新するため、Matter.js 側が接続制約のワールド軸オフセット（`c.pointA` / `c.pointB`）を自動回転しない。マウス回転ハンドルやインスペクタ角度スライダーから角度を変更する際は、**必ず `setBodyAngleSafely()` または `rotateBodiesAroundPivotSafely()` を経由させること**。
- **他物体へ取り付けた歯車の衝突グループ規則＆発電機付／固定なしモード**：`createGear(..., { hostBody, mountType })` は `mountType: 'pin' | 'generator' | 'bolt' | 'none'` をサポートする。`'pin'` / `'generator'` / `'bolt'` で別物体へ取り付ける際は `ignoreCollisionPair(hostBody, gear)` によって母体との干渉のみを除外し、**`hostBody.collisionFilter.group`（負グループ）を歯車へコピーしてはならない**。`mountType === 'generator'` 時は `effectiveMotor = 0` の軸ピン取付＋中心に回転発電機をボルト固定したグループ（`発電歯車`）を自動生成する（ただし復元時の `skipPin: true` 時は発電機を重複生成しない）。`mountType === 'bolt'` / `'none'` 時も `motorRadPerSec = 0` に固定し、`'none'` 時は制約を一切生成しない。
- **複合剛体ワールド描画の変換隔離ルール（歯車サーモ幽霊防止）**：`_drawGear` のようにワールド座標（`part.vertices`）とローカル座標（`ctx.translate(pos); ctx.rotate(angle)`）を混在させる描画関数では、**ローカル変換ブロックを必ず `ctx.save()` / `ctx.restore()` で閉じること**（閉じ忘れると直後の `_drawWorldPolyThermalOverlay` がワールド頂点を二重変換して歯車周囲に浮遊する幽霊ポリゴンを描くバグが再発する）。
- **ドラッグ／視点移動の張り付き防止規約**：キャンバス上の `pointermove` / `pointerup` / `pointercancel` は必ず `window` へも登録し（併せて `window` の `blur` と `canvas` の `lostpointercapture` で終了）、さらに `e.isTrusted && e.pointerType === 'mouse' && e.buttons === 0` を検知した時点で即座に `endPointer()` を呼ぶことで、お気に入り欄やツール欄など UI オーバーレイ上でマウスボタンを離しても視点移動・ドラッグが張り付かないように維持すること。

### 4.11 電気・回路システムの不変条件（地雷ポイント）
- **トグルスイッチのエッジトリガー捕捉順序**：`sim.update()` 内で `electric.stepFrom120Hz()` を **必ず `this.justPressedKeys.clear()` の直前**に呼び、かつトグルスイッチの `justPressedKeys` 判定は 60Hz 分周側（`_step60Hz`）ではなく **毎 120Hz 実行される `stepFrom120Hz()` の冒頭**で行うこと（奇数サブステップでのキー入力取りこぼしを完全防止）。
- **遅延／クロックリレーの方向性絶縁**：`relay` は必ず `sb.conductive = false` とし、導線接続時に左端子 `port === 'in'`・右端子 `port === 'out'` を厳密に分離すること（パッシブ接触や無方向エッジに乗せると入力と出力が短絡して遅延が機能しなくなる）。
- **電動ピストンのペア同期と復元 (`skipHead: true`)**：`createPiston` は `base (kind:'piston')` と `head (kind:'pistonHead')` を同一 `groupId`＋`pistonRod` 制約で生成する。デシリアライズ時は `createGear` の `skipPin: true` と同様に必ず **`{ skipHead: true }` を渡して二重ヘッド生成を防ぐこと**。削除時は `removeBodySafely` で `pistonRod` 相方と全接続導線を連動削除し、インスペクタ選択時は `{ base, head }` 2体ペアを単一ピストンとして直接開くこと。
- **既存ギミックとの後方互換性（自動電気制御 ON）**：`gear`, `wheel`, `conveyor`, `laser`, `thermal`, `spawner`, `thruster`, `blackhole` は初期値 `electricControlled = false` で従来通り単独動作し、ユーザーが `導線` ツールで接続した時のみ自動で `electricControlled = true` に切り替える（JSON / Undo 復元時は `skipAutoElectricControl: true` を渡して保存済みフラグを忠実に復元）。
- **蓄電池 (`powerMode === 'storage'`) の 2 パス自己充電防止と発電抵抗安定化**：回路ソルバ `_step60Hz` は必ず **Pass 1（外部電源・発電機・リレー出力のみを伝播した `extVoltMap`）→ 蓄電池の充電判定 → Pass 2（放電中蓄電池をシードした `voltMap`）** の 2 段階で評価すること（1 パスに混ぜると蓄電池が自身の出力で自己充電ループを起こす）。発電機の発電抵抗（レンツ電磁ブレーキ）は接続回路アイランドの総消費負荷 `compLoad` に応じた指数減衰 `Math.exp(-loadDrag * 2.1 * dt)` を発電機本体とボルト結合母体へ適用するため、高負荷時でも角速度が反転・発散しない。
- **キー専用スイッチ (`switchMode === 'key'`)・絶縁軸ピン端子 (`port === 'pin'`)・過電流発熱ルール**：`switchMode === 'key'` は `handleCollisionImpact` の衝撃反転から完全に除外する。`導線` を軸ピンへスナップ接続（`portA/B === 'pin'`）した場合は `axlePinEdges` を経由して `sb.axleVoltage` のみへ給電し、`sb.voltage` は `0` のまま保つため **軸ピン給電時のみ何 V 流しても一切発熱しない**（一方、歯車・鉄ブロック・鉄球の本体導体へ直接 `>= 24V` を通電した場合は過電流ジュール発熱が発火する）。
- **空力・風システムの安定性＆送風機ダクト再構築規約 (`src/wind.js`, `src/entities.js`)**：空力による 1 ステップ速度変化は相対風速の `<= 40%`（かつ `<= 480 px/s`）へクランプして高風力 (`fanPower = 4000`) 時も発散を防ぎ、風線パーティクルは事前確保済み固定プール（`STREAMLINE_POOL_SIZE = 72`）を再利用すること。送風機ダクト幅や `fanOpenBack`（背面閉鎖の単一矩形 ⇔ 上下 `8px` 枠のみの 2 本レール空洞複合体）を変更する際は直接 `sb.fanWidth` や `isSensor` を触らず必ず `rebuildFanGeometry(body, newWidth, newOpenBack)` / `resizeFanWidth(body, w)` 経由で**必ず原点 `(0, 0, angle=0)` へ戻してから `Body.setParts` して元の座標・角度へ復元**し（原点以外で `Body.setParts` を呼ぶと Matter.js 内部で `body.bounds` が `2 * pos` へ二重加算される地雷あり）、`sb.h === sb.fanWidth`・`parts[i].sbParent`・`collisionFilter` の整合性を維持すること。
- **個別干渉回避リンク (`customIgnoreIds`) の保護**：`restoreCollisionPairIfUnpinned()` は `hasCustomNoCollidePair(a, b)` が真の間は `sbIgnore` を解除しない。また剛体削除時は `removeBodySafely` から必ず `clearCustomNoCollideForBody()` を呼んで相手側配列から残留 ID を除去すること。
- **流体導電の非破壊ルール**：水・溶融金属への帯電判定は `water.particles` 配列に対する読み取り＆ `p.voltage` / `p.temp` 更新のみを行い、SPH 粒子配列の削除や上限リサイクルを行ってはならない。
- **高電圧アーク放電 (`_stepArcDischarges`) の安定性規約**：アーク放電は `vA >= 30V`・`vA - vB >= 24V`（スイッチ・リレー・直接導線済みペア・`sbIgnore` 除外）でのみ発火させ、必ず Pass 2 伝播直後の `preVolt` スナップショット基準で判定してから空中導通分を `propagate()` すること（同一ステップで相手電圧を書き換えて再判定するとフレーム毎の点滅フリッカーが起きる）。また `resizeThrusterScale()` も `rebuildFanGeometry()` と同様に原点 `(0,0,angle=0)` で `Body.setParts` を呼んで `body.bounds` 二重加算を防ぐこと。

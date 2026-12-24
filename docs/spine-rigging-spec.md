# 《星嵐浮嶼》HATactic — Spine 2D Pro 高規格商業化骨骼動畫標準

> **已拍板標準**：**Spine 4.2+ Pro**（含 Physics Constraints 物理約束 + Skins 造型系統 + Binary `.skel` 匯出）× **PixiJS v8 (`@esotericsoftware/spine-pixi-v8`)** × **Capacitor（iOS / Android）**。

---

## 1. 美術規格與畫布標準（高規格版）

| 項目 | 規格要求 | 說明 |
| :--- | :--- | :--- |
| **角色比例** | **4.5 ～ 5.5 頭身（微寫實戰棋比例）** | 保持成熟型格、唔會可愛 Q 版；同時喺手機細六角格動作清晰 |
| **原畫 PSD 畫布** | **2048 × 2048 px（RGBA 300 DPI）** | 每個部位獨立圖層，關節重疊位必須完整 **Overpaint（補繪圓弧）** |
| **Texture Atlas** | **最大 2048 × 2048 px（單角色 / 單造型建議 1024 × 1024 px）** | Premultiplied Alpha（PMA）開啟，Padding ≥ 4px，避免邊緣黑線 |
| **朝向與軸心** | 統一面朝 **右方（+X）**；Root 原點位於 **雙腳正中地面 `(0, 0)`** | 轉向直接 `scaleX = -1`；精準對齊等距六角格中心 |
| **線稿與光影** | 與戰場統一「微厚塗 + 清晰暗色線稿 + 冷青環境反光（Rim Light）」 | 配合星嵐浮嶼科幻夢幻天幕，徹底消除貼紙割裂感 |
| **大圖與棋子分工** | **立繪**：7.5 頭身全精細插畫（抽卡 / 頭像 / 劇情）<br>**戰場**：4.5–5.5 頭身 Spine 4.2 骨骼模型 | 商業戰棋手遊標準架構 |

---

## 2. Spine 4.2 Pro 匯出設定（工程對接規範）

請美術 / 外包交付以下 **3 個檔案** 至 `public/spine/<unit_id>/`：
* `<unit_id>.skel`（**Binary 二進制格式**，體積比 JSON 細 60%+，載入更快）
* `<unit_id>.atlas`（Texture Atlas 索引檔）
* `<unit_id>.png`（PMA 預乘透明貼圖）

> **匯出勾選清單**：
> - Spine Version：**4.2.x Pro**（不可混用 3.8 / 4.1）
> - Binary Export：✅（開發調試期可額外附帶 `.json`）
> - Pack：**Attachments**（自動裁切透明邊）
> - Premultiply alpha：✅ **ON**
> - Strip whitespace X/Y：✅ **ON**
> - Max width / height：**2048 × 2048**
> - Default Mix Duration：**0.12s ～ 0.18s**（動作切換絲滑過渡）

---

## 3. 進階骨骼與動態要求（High-Spec Checklist）

1. **IK Constraints（反向動力學）**：
   * `ik_foot_L`、`ik_foot_R` 鎖定腳底，行路踩地唔滑步（No foot sliding）。
2. **Physics Constraints（Spine 4.2 原生即時物理）**：
   * 必須應用於：`hair_front`、`hair_back`、`coat_tail_back`、`coat_tail_front_L/R`、`belt_ribbon`。
   * 移動、急停、施法後仰時會自動產生自然慣性回彈，**唔使逐條 Keyframe 手 K**。
3. **Mesh 變形（網格權重）**：
   * 長袍、披風、頭髮、能量光帶必須綁定 Mesh 權重（Weights），禁止硬紙板旋轉。
4. **Skin Placeholders（換造型 / 抽卡必備）**：
   * 所有可替換部件（服裝、武器、背部光環、頭飾）必須放喺 **Skin Placeholder** 內。
   * 預設命名：`skin_default`、`skin_aurora_01`、`skin_limited_01`…
5. **獨立特效分離**：
   * 劍氣、飛箭、躍遷光束、粒子爆發由程式（PixiJS Particle / Shader）接管；Spine 內只需預留掛點 Slot（`slot_vfx_hand_R`、`slot_vfx_weapon`、`slot_back_fx`）與 Event。

---

## 4. 標準拆件清單（以「星拓指揮官・陸離」為母本）

| 分類 | 圖層命名 | 說明 |
| :--- | :--- | :--- |
| 頭部 | `head`, `eye_L`, `eye_R`, `eyelid_L`, `eyelid_R`, `mouth` | 支援待機眨眼、攻擊皺眉表情切換 |
| 髮型（物理） | `hair_front`, `hair_side_L`, `hair_side_R`, `hair_back` | 銀白短髮分層，綁 Physics |
| 軀幹 | `neck`, `torso_upper`, `torso_lower`, `brooch_cyan` | 深藍長袍 + 米白背心 + 青藍菱形徽章 |
| 手臂 | `pauldron_R`, `arm_upper_L/R`, `arm_lower_L/R`, `hand_L/R` | 含古金滾邊、青光電路條紋、黑手套 |
| 下肢 | `thigh_L/R`, `calf_L/R`, `foot_L/R` | 含深藍金邊長靴 + 青光護膝 |
| 飄動件（物理） | `coat_tail_back`, `coat_tail_front_L/R`, `belt_ribbon` | Mesh + Physics 鏈 |
| 掛點 Slots | `slot_weapon_L`, `slot_weapon_R`, `slot_back_fx` | 金青指揮光棒、右手全息火花、5 粒五行法球 |

---

## 5. 標準動作狀態與事件對接表

| 動畫名 | 時長 | 循環 | 必須包含之 Event 標記 | 遊戲邏輯觸發 |
| :--- | :---: | :---: | :--- | :--- |
| `idle` | 1.8s | ✅ | — | 呼吸起伏、2–4s 隨機眨眼、光球緩慢環繞 |
| `walk` | 0.62s | ✅ | `event_footstep` (0.16s, 0.47s) | 踏步音效、腳底星塵粒子 |
| `attack` | 0.72s | ❌ | `event_hit` (0.26s) | 觸發扣血、浮動數字、Screen Shake、受擊白閃 |
| `cast` | 0.92s | ❌ | `event_vfx_spawn` (0.36s) | 觸發軌道躍遷光束 / 治療 / 範圍技能 |
| `hit` | 0.36s | ❌ | — | 後仰受擊 + 程式白閃 |
| `victory` | 1.4s | ❌ | — | 收武器定格 |
| `defeat` | 0.9s | ❌ | `event_fade_out` (0.65s) | 撤離 / 星塵消散動畫 |

---

## 6. 3 套商業母骨骼模板規劃

| 模板 ID | 適用角色 | 未來抽卡擴充效益 |
| :--- | :--- | :--- |
| `tpl_human_melee` | 指揮官、星刃劍衛、赤焰先鋒、磐岳重盾 | 共用近戰揮擊 / 突刺 / 格擋動作 |
| `tpl_human_ranged` | 翠影遊俠、瀾星醫療官 | 共用拉弓 / 舉杖施法 / 治癒動作 |
| `tpl_astral_beast` | 異變刃犬、晶蝕妖狼、晶岩巨獸、熔核守機 | 共用四足奔跑 / 撲擊 / 砲擊動作 |

---

## 7. 前端整合架構（PixiJS v8 + Spine）

未來收到第一個 `.skel` + `.atlas` + `.png` 後，專案會按以下結構接入：
* `public/spine/<unit_id>/` — 存放二進制 `.skel`、`.atlas`、`.png`
* `src/game/spineLoader.ts` — 預載入、快取 Atlas、切換 Skin、監聽 `event_hit` / `event_vfx_spawn`
* `src/game/pixiRenderer.ts` — 取代現有 Canvas 2D 單位繪製層，整合 **Spine 骨骼角色 + 六角格等距地形 + 光影 Shader**

# Texture-First Assets Directory

將美術 AI 生成（並已去背透明底）嘅 PNG 貼圖放落以下路徑，`pixiRenderer.ts` 會自動載入並取代程式幾何繪製（缺圖時自動保留程式 fallback，唔會報錯）：

- `public/assets/bg/space_sky_core.png` — 純淨深空星雲＋底部大藍行星＋右上光核（無 UI / 無字 / 無浮嶼 / 無角色）
- `public/assets/islands/stage_01_base.png` — （可選）整座預烤浮嶼底圖
- `public/assets/tiles/hex_stone.png` — 等距六角石磚
- `public/assets/tiles/hex_moss.png` — 等距六角苔原石磚
- `public/assets/tiles/hex_circuit.png` — 等距六角合金電路板
- `public/assets/tiles/hex_crystal_cyan.png` — 等距六角青晶簇格
- `public/assets/tiles/hex_crystal_violet.png` — 等距六角紫晶簇格
- `public/assets/tiles/hex_pad_gold.png` — 金色能量節點格
- `public/assets/tiles/hex_pad_cyan.png` — 青色能量節點格
- `public/spine/<unit_id>/` — 未來 Spine 4.2+ 匯出檔（`.skel`, `.atlas`, `.png`）

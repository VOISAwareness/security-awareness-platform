# Badge renders

Raw Nano Banana generations for the Level badges, three badges per PNG, from the
prompts in `src/assets/BadgeImagePrompt.txt` (game rank-badge style: each level a
visible upgrade). `style-reference.png` is the earlier clay style, no longer used. Kept out of `src/` so the large
source PNGs are never bundled. Each is cut into single badges and published as
`src/assets/badges/<id>-128/256/512/1024.webp` (1024 x 1280 canvas, transparent,
bottoms aligned), the names `GlobalComponents/badgeImages.js` already reads.

| File | Left → right |
|---|---|
| `L1-new-joiner.png` | L1G1, L1G2, L1G3 |
| `L2-aware-user.png` | L2G1, L2G2, L2G3 |
| `L3-safe-handler.png` | L3G1, L3G2, L3G3 |
| `L4-phish-catcher.png` | L4G1, L4G2, L4G3 |
| `L5-security-champion.png` | L5G1, L5G2, L5G3 |
| `L6-security-defender.png` | L6G1, L6G2, L6G3 |
| `L7-cyber-guardian.png` | L7G1, L7G2, L7G3 |
| `L0-LN1-LN2-below-zero.png` | L0, LN1, LN2 |

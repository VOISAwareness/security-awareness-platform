# Badge renders

Raw Nano Banana generations for the Level badges, three badges per PNG, from the
prompts in `src/assets/BadgeImagePrompt.txt` (v10: clay badges with layered jewel-tone colour).
`style-reference.png` is the clay style reference: attach it to Prompt 1. Each is cut into single badges and published as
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

## Where the source PNGs are

**Not in git.** The eight render files in the table are 16-19 MB each (about 143 MB together). A file
that large stays in the repository's history for good, in every clone and every copy
of the repository, so they are kept in the team's shared storage instead (ask the
badge artist), under the file names in the table. The published `.webp` files in
`src/assets/badges/` are what the app uses, and are all that is needed to build it.
If they must be versioned, use Git LFS rather than a plain commit.

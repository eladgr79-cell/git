# GIT Design Source Manifest

## Primary design source

- `Pasted Text.txt.txt` (3,672 lines)
- `51C57F92-BF18-45A9-B97C-D57400169202_Pasted Text.txt` (1,252 lines)

## Preserved components

| Component | Source | Preserved implementation | Integration |
|---|---|---|---|
| LiquidGlassOrb | ReactDrops registry `liquid-glass-orb.json` | `src/components/liquid-glass-orb.tsx`, `src/components/liquid-glass-orb.css` | Agent state and audio envelope in `src/App.tsx` |
| GradientASCII | Design source lines 916-1796 plus CSS lines 33-46 | `src/components/GradientASCII.tsx`, `src/components/GradientASCII.css` | Live atmospheric background |
| FolderFloat | Design source lines 1800-2214 plus CSS lines 82-359 | `src/components/FolderFloat.tsx`, `src/components/FolderFloat.css` | Recent files and file-opening actions |
| GlassSurface | Design source lines 2216-3037 plus CSS lines 394-558 | `src/components/GlassSurface.tsx`, `src/components/GlassSurface.css` | Settings glass surface |
| ElasticSlider | Design source lines 3041-3671 plus CSS lines 595-811 | `src/components/ElasticSlider.tsx`, `src/components/ElasticSlider.css` | Speaker-volume control |

## Dependencies

- React 18
- Electron 33
- Vite 6
- GSAP
- Matter.js
- Hugeicons React and Hugeicons core free icons
- WebGL2

## License notes

The LiquidGlassOrb files include ReactDrops Component License 1.0 in their source header. The source is integrated into this finished application rather than republished as a reusable component asset. Glass-HQ Liquid Glass is MIT licensed. Review third-party dependency licenses before redistribution.

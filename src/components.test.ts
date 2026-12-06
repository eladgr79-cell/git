import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

describe('preserved design components', () => {
  it('contains every required component implementation', () => {
    const paths = [
      'src/components/liquid-glass-orb.tsx',
      'src/components/GradientASCII.tsx',
      'src/components/FolderFloat.tsx',
      'src/components/GlassSurface.tsx',
      'src/components/ElasticSlider.tsx'
    ];
    for (const file of paths) expect(fs.existsSync(file), file).toBe(true);
  });

  it('includes manifest and source license header', () => {
    expect(fs.existsSync('DESIGN_SOURCE_MANIFEST.md')).toBe(true);
    expect(fs.readFileSync('src/components/liquid-glass-orb.tsx', 'utf8')).toContain('ReactDrops Component License');
  });
});

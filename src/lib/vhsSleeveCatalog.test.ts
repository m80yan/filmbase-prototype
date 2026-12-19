import { describe, expect, it } from 'vitest';
import {
  findVhsSleeve,
  vhsPreviewHeaderLabel,
  vhsSpreadTextureUrl,
  VHS_SLEEVE_CATALOG,
} from './vhsSleeveCatalog';

describe('findVhsSleeve', () => {
  it('matches the four hardcoded titles and years', () => {
    expect(findVhsSleeve('A Clockwork Orange', 1971)?.spreadUrl).toContain(
      '28ea64e4-249e-49d5-9d05-a2a6a588f7ad',
    );
    expect(findVhsSleeve('Akira', 1988)?.spreadUrl).toContain('ec2a59d6-10c0-47b1-a92c-147379abee42');
    expect(findVhsSleeve('american beauty', 1999)?.title).toBe('American Beauty');
    expect(findVhsSleeve('American History X', 1998)?.year).toBe(1998);
  });

  it('returns null when the film has no sleeve', () => {
    expect(findVhsSleeve('2001: A Space Odyssey', 1968)).toBeNull();
    expect(findVhsSleeve('The Godfather', 1972)).toBeNull();
    expect(findVhsSleeve('Akira', 1999)).toBeNull();
    expect(findVhsSleeve('', 1988)).toBeNull();
  });

  it('keeps four spread hotlinks and does not invent extra films', () => {
    expect(VHS_SLEEVE_CATALOG).toHaveLength(4);
    expect(VHS_SLEEVE_CATALOG.every((sleeve) => sleeve.spreadUrl.endsWith('/spread.jpg'))).toBe(true);
    expect(VHS_SLEEVE_CATALOG.every((sleeve) => sleeve.source === 'videotapes.io')).toBe(true);
  });
});

describe('vhsSpreadTextureUrl', () => {
  it('rewrites the CDN host onto the same-origin proxy path', () => {
    expect(
      vhsSpreadTextureUrl(
        'https://covers.videotapes.io/sleeves/ec2a59d6-10c0-47b1-a92c-147379abee42/836c7580/spread.jpg',
      ),
    ).toBe('/vhs-covers/sleeves/ec2a59d6-10c0-47b1-a92c-147379abee42/836c7580/spread.jpg');
  });
});

describe('vhsPreviewHeaderLabel', () => {
  it('omits region when empty and appends it when provided', () => {
    expect(vhsPreviewHeaderLabel('Akira', 1988)).toBe('Akira - 1988');
    expect(vhsPreviewHeaderLabel('Akira', 1988, '')).toBe('Akira - 1988');
    expect(vhsPreviewHeaderLabel('Akira', 1988, '   ')).toBe('Akira - 1988');
    expect(vhsPreviewHeaderLabel('Akira', 1988, 'UK')).toBe('Akira - 1988 - UK');
  });
});

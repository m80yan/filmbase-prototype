import { describe, expect, it } from 'vitest';
import {
  findVhsCatalogEntry,
  findVhsSleeve,
  findVhsSleeveVersions,
  vhsPreviewHeaderLabel,
  vhsSpreadTextureUrl,
  VHS_CLAMSHELL_FOLDS,
  VHS_SLEEVE_CATALOG,
  VHS_SLIPCASE_FOLDS,
  type VhsFilmCatalogEntry,
} from './vhsSleeveCatalog';

describe('findVhsSleeve & versions catalog', () => {
  it('matches the four hardcoded titles and years with one version each', () => {
    expect(findVhsSleeve('A Clockwork Orange', 1971)?.spreadUrl).toContain(
      '28ea64e4-249e-49d5-9d05-a2a6a588f7ad',
    );
    expect(findVhsSleeve('Akira', 1988)?.spreadUrl).toContain('ec2a59d6-10c0-47b1-a92c-147379abee42');
    expect(findVhsSleeve('american beauty', 1999)?.title).toBe('American Beauty');
    expect(findVhsSleeve('American History X', 1998)?.year).toBe(1998);

    expect(VHS_SLEEVE_CATALOG).toHaveLength(4);
    for (const entry of VHS_SLEEVE_CATALOG) {
      expect(entry.versions).toHaveLength(1);
      expect(entry.versions[0].spreadUrl.endsWith('/spread.jpg')).toBe(true);
      expect(entry.versions[0].source).toBe('videotapes.io');
      expect(entry.versions[0].region).toBe('');
      expect(entry.versions[0].caseType).toBeUndefined();
    }
  });

  it('supports multiple sleeve versions per film with distinct metadata', () => {
    const multiCatalog: readonly VhsFilmCatalogEntry[] = [
      {
        title: 'American History X',
        year: 1998,
        versions: [
          {
            spreadUrl: 'https://covers.videotapes.io/sleeves/uk-ed/spread.jpg',
            region: 'UK',
            label: 'Entertainment in Video',
            caseType: 'clamshell',
            folds: VHS_CLAMSHELL_FOLDS,
            width: 1586,
            height: 1213,
            source: 'videotapes.io',
          },
          {
            spreadUrl: 'https://covers.videotapes.io/sleeves/us-ed/spread.jpg',
            region: 'USA',
            label: 'New Line Home Video',
            caseType: 'slipcase',
            folds: VHS_SLIPCASE_FOLDS,
            width: 1400,
            height: 1100,
            source: 'videotapes.io',
          },
        ],
      },
      {
        title: 'Empty Editions Film',
        year: 2000,
        versions: [],
      },
    ];

    const entry = findVhsCatalogEntry('American History X', 1998, multiCatalog);
    expect(entry?.versions).toHaveLength(2);

    const allVersions = findVhsSleeveVersions('American History X', 1998, multiCatalog);
    expect(allVersions).toHaveLength(2);
    expect(allVersions[0]).toMatchObject({
      title: 'American History X',
      year: 1998,
      region: 'UK',
      caseType: 'clamshell',
      label: 'Entertainment in Video',
    });
    expect(allVersions[1]).toMatchObject({
      title: 'American History X',
      year: 1998,
      region: 'USA',
      caseType: 'slipcase',
      label: 'New Line Home Video',
    });

    // 默认取第 0 条，也可按索引取第二条；越界或空 versions 返回 null
    expect(findVhsSleeve('American History X', 1998, 0, multiCatalog)?.region).toBe('UK');
    expect(findVhsSleeve('American History X', 1998, 1, multiCatalog)?.region).toBe('USA');
    expect(findVhsSleeve('American History X', 1998, 2, multiCatalog)).toBeNull();
    expect(findVhsSleeve('Empty Editions Film', 2000, 0, multiCatalog)).toBeNull();
  });

  it('returns null when the film has no sleeve', () => {
    expect(findVhsSleeve('2001: A Space Odyssey', 1968)).toBeNull();
    expect(findVhsSleeve('The Godfather', 1972)).toBeNull();
    expect(findVhsSleeve('Akira', 1999)).toBeNull();
    expect(findVhsSleeve('', 1988)).toBeNull();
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
    expect(vhsPreviewHeaderLabel('American History X', 1998, 'USA')).toBe(
      'American History X - 1998 - USA',
    );
  });
});

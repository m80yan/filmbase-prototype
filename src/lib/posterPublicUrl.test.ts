import { describe, expect, it } from 'vitest';
import { posterPublicUrl } from './posterPublicUrl';

describe('posterPublicUrl', () => {
  it('builds a public object url without a signed token', () => {
    const url = posterPublicUrl('shared/tt0133093/poster.jpg');
    expect(url).toContain('/storage/v1/object/public/filmbase-posters/shared/tt0133093/poster.jpg');
    expect(url).not.toContain('/object/sign/');
    expect(url).not.toContain('token=');
  });
});

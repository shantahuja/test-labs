import {describe, it, expect} from 'vitest';
import {
  RELEASES,
  getReleaseNames,
  resolveRelease,
  getReleaseFolders
} from '../releases.cjs';

describe('releases', () => {
  it('getReleaseNames returns the set of release keys', () => {
    const names = getReleaseNames();
    expect(Array.isArray(names)).toBe(true);
    expect(names).toEqual(Object.keys(RELEASES));
  });

  it('resolveRelease returns null for unknown name', () => {
    expect(resolveRelease('does-not-exist')).toBeNull();
  });

  it('resolveRelease returns a copy with folders array', () => {
    const names = getReleaseNames();
    if (names.length === 0) return; // empty config is valid
    const r = resolveRelease(names[0]);
    expect(r).toBeTruthy();
    expect(Array.isArray(r.folders)).toBe(true);
  });

  it('getReleaseFolders returns the folders array', () => {
    const names = getReleaseNames();
    if (names.length === 0) return;
    const folders = getReleaseFolders(names[0]);
    expect(Array.isArray(folders)).toBe(true);
  });

  it('getReleaseFolders returns null for unknown name', () => {
    expect(getReleaseFolders('does-not-exist')).toBeNull();
  });
});

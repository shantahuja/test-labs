import {describe, it, expect} from 'vitest';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {splitFolders} = require('../run-schedule.cjs');

describe('run-schedule.cjs — splitFolders', () => {
  it('puts all folders in base when no releases have instance bindings', () => {
    const {baseFolders, boundReleases} = splitFolders(['shared', 'next']);
    expect(baseFolders).toEqual(['shared', 'next']);
    expect(boundReleases).toHaveLength(0);
  });

  it('returns empty base and no bound releases for an empty folder list', () => {
    const {baseFolders, boundReleases} = splitFolders([]);
    expect(baseFolders).toHaveLength(0);
    expect(boundReleases).toHaveLength(0);
  });

  it('preserves order of base folders', () => {
    const {baseFolders} = splitFolders(['next', 'shared']);
    expect(baseFolders).toEqual(['next', 'shared']);
  });
});

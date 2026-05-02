import {describe, it, expect} from 'vitest';
import {parseArgs} from '../launcher.cjs';

describe('batchLauncher.parseArgs', () => {
  it('no args: defaults', () => {
    const opts = parseArgs([]);
    expect(opts.batchName).toBeNull();
    expect(opts.specFile).toBeNull();
    expect(opts.extraArgs).toEqual([]);
    expect(opts.openReport).toBe(false);
    expect(opts.showHelp).toBe(false);
    expect(opts.releaseName).toBeNull();
  });

  it('group name as first positional', () => {
    const opts = parseArgs(['dom']);
    expect(opts.batchName).toBe('dom');
  });

  it('--spec consumes the next arg', () => {
    const opts = parseArgs(['--spec', 'dom']);
    expect(opts.specFile).toBe('dom');
  });

  it('--spec without value throws', () => {
    expect(() => parseArgs(['--spec'])).toThrow();
    expect(() => parseArgs(['--spec', '--headed'])).toThrow();
  });

  it('--headed and --debug pass through', () => {
    const opts = parseArgs(['--headed', '--debug']);
    expect(opts.extraArgs).toContain('--headed');
    expect(opts.extraArgs).toContain('--debug');
  });

  it('unknown -- flag is forwarded to Playwright', () => {
    const opts = parseArgs(['--workers=1', '--grep', 'smoke']);
    expect(opts.extraArgs).toContain('--workers=1');
    expect(opts.extraArgs).toContain('--grep');
    expect(opts.extraArgs).toContain('smoke');
  });

  it('--help sets showHelp', () => {
    expect(parseArgs(['--help']).showHelp).toBe(true);
    expect(parseArgs(['-h']).showHelp).toBe(true);
  });

  it('--report sets openReport', () => {
    expect(parseArgs(['--report']).openReport).toBe(true);
  });

  it('extra positional after group throws', () => {
    expect(() => parseArgs(['dom', 'extra'])).toThrow();
  });

  it('combined: group + --spec + --headed', () => {
    const opts = parseArgs(['dom', '--spec', 'home', '--headed']);
    expect(opts.batchName).toBe('dom');
    expect(opts.specFile).toBe('home');
    expect(opts.extraArgs).toContain('--headed');
  });
});

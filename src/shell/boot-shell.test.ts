import { describe, expect, it } from 'vitest';

import { BootShell } from './boot-shell';

describe('BootShell', () => {
  it('derives a stable style key from the mark', () => {
    expect(BootShell.styleKeyFor('Cordon')).toBe('cordon');
    expect(BootShell.styleKeyFor('  Harbour ')).toBe('harbour');
  });

  it('rejects use after dispose', () => {
    const shell = new BootShell({ mark: 'Demo' });
    shell.dispose();
    expect(shell.disposed).toBe(true);
    expect(() => {
      shell.hideBoot();
    }).toThrow(/disposed/);
  });
});

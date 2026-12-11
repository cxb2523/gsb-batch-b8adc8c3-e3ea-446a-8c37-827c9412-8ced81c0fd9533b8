import { describe, expect, it } from 'vitest';
import * as T from 'three-oracle';

import * as C from './constants';

describe('shim constants match three r180', () => {
  it('every numeric constant three also exports has the same value', () => {
    const oracle = T as unknown as Record<string, unknown>;
    const mismatches = Object.entries(C)
      .filter(
        ([name, v]) =>
          typeof v === 'number' && typeof oracle[name] === 'number' && oracle[name] !== v,
      )
      .map(([name, v]) => `${name}: shim ${v}, three ${oracle[name]}`);
    expect(mismatches).toEqual([]);
  });
});

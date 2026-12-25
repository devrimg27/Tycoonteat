import { describe, expect, it } from 'vitest';
import { API_REVISION, PROTOCOL, SCHEMA_VERSION, checkProtocol, protocolOf } from '../src/index';

describe('protocol', () => {
  it('rises with the game schema and with the API', () => {
    expect(PROTOCOL).toBe(protocolOf(SCHEMA_VERSION, API_REVISION));
    expect(protocolOf(22, 1)).toBeGreaterThan(protocolOf(21, 999));
    expect(protocolOf(21, 2)).toBeGreaterThan(protocolOf(21, 1));
  });

  it('says which side is behind', () => {
    expect(checkProtocol(String(PROTOCOL))).toBe('same');
    expect(checkProtocol('21001', 22_001)).toBe('app-old');
    expect(checkProtocol('22001', 21_001)).toBe('server-old');
    for (const odd of ['', 'x', '-1', '1e9', '99999999999']) {
      expect(checkProtocol(odd, 21_001)).toBe('app-old');
    }
  });
});

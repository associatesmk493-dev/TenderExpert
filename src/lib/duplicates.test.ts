import { describe, expect, it } from 'vitest';
import { matchDuplicates, normHost, normName, normPhone } from './duplicates';

describe('duplicate matching', () => {
  it('ignores legal suffixes, case and punctuation', () => {
    expect(normName('Alpha Valves Pvt. Ltd.')).toBe(normName('ALPHA VALVES private limited'));
    expect(normPhone('+91 98765-43210')).toBe('9876543210');
    expect(normHost('https://www.Alpha.com/about')).toBe('alpha.com');
  });
  it('reports why a lead looks like a repeat', () => {
    const rows = [{ id: '1', organization_name: 'Alpha Valves Limited', phone: '09876543210', website: 'alpha.com' }, { id: '2', organization_name: 'Beta Pumps', phone: '1111111111' }];
    const hits = matchDuplicates({ name: 'Alpha Valves Pvt Ltd', phone: '+91 9876543210' }, rows);
    expect(hits).toHaveLength(1);
    expect(hits[0].reason).toMatch(/company name/);
    expect(hits[0].reason).toMatch(/phone/);
  });
  it('finds nothing for a different company', () => {
    expect(matchDuplicates({ name: 'Gamma Tech', phone: '2222222222' }, [{ id: '1', organization_name: 'Alpha Valves', phone: '9876543210' }])).toEqual([]);
  });
});

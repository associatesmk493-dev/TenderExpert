import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import { termsSchedule } from './orders';

const total = (rows: ReturnType<typeof termsSchedule>) => rows.reduce((s, r) => s + r.amount + r.gst_amount, 0);

describe('termsSchedule', () => {
  it('splits by the advance percentage and adds GST', () => {
    const rows = termsSchedule(475000, 18, 40);
    expect(rows.map((r) => [r.percentage, r.amount, r.gst_amount])).toEqual([[40, 190000, 34200], [60, 285000, 51300]]);
    expect(total(rows)).toBe(560500);
  });
  it('makes a single row for 100% upfront', () => {
    expect(termsSchedule(200000, 18, 100)).toHaveLength(1);
    expect(total(termsSchedule(200000, 18, 100))).toBe(236000);
  });
});

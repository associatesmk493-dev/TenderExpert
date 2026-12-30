/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from '@/integrations/supabase/client';

export const money = (v: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(v || 0);
export const today = () => new Date().toISOString().slice(0, 10);

export const PAYMENT_MODELS = ['80_20', '70_30', '50_50', 'milestone', 'monthly_retainer', 'success_fee'] as const;
const MODEL_LABEL: Record<string, string> = {
  '80_20': '80% advance, 20% on completion', '70_30': '70% advance, 30% on completion', '50_50': '50% advance, 50% on completion',
  milestone: 'Milestone based', monthly_retainer: 'Monthly retainer', success_fee: 'Success fee',
};
export const payLabel = (model?: string | null) => MODEL_LABEL[model || ''] || String(model || '—').replace(/_/g, ' ');

const paise = (v: number) => Math.round(v * 100) / 100;
export const gstOn = (amount: number, rate: number) => paise((amount * rate) / 100);
/** Payment rows for an order that follows the lead's terms (e.g. 40% advance), with GST on each row. */
export function termsSchedule(value: number, rate: number, advancePct: number) {
  const advance = paise((value * advancePct) / 100);
  const rows = advancePct >= 100
    ? [{ milestone_name: 'Project payment', sequence_no: 1, percentage: 100, amount: paise(value) }]
    : [
        { milestone_name: 'Advance', sequence_no: 1, percentage: advancePct, amount: advance },
        { milestone_name: 'Final balance', sequence_no: 2, percentage: 100 - advancePct, amount: paise(value - advance) },
      ];
  return rows.map((r) => ({ ...r, gst_amount: gstOn(r.amount, rate) }));
}

/** Creates the payment schedule of an order that has none. The database function leaves GST out, so it is added here. */
export async function buildSchedule(order: { id: string; payment_model: string; contract_value: number; gst_rate: number; start_date: string | null; target_completion_date: string | null }, advancePct: number): Promise<string | null> {
  const table = () => supabase.from('b2g_payment_milestones' as any);
  if (order.payment_model === 'milestone' && advancePct > 0) {
    const rows = termsSchedule(order.contract_value, order.gst_rate, advancePct).map((r) => ({ ...r, project_id: order.id, due_date: r.sequence_no === 1 && advancePct < 100 ? order.start_date : order.target_completion_date }));
    return (await table().insert(rows as any)).error?.message ?? null;
  }
  const made = await supabase.rpc('generate_payment_milestones' as any, { target_project: order.id });
  if (made.error) return made.error.message;
  const { data, error } = await table().select('id,amount').eq('project_id', order.id);
  if (error) return error.message;
  for (const m of (data as any[]) || []) {
    const saved = await table().update({ gst_amount: gstOn(Number(m.amount), order.gst_rate) } as any).eq('id', m.id);
    if (saved.error) return saved.error.message;
  }
  return null;
}

export const ORDER_STATUS = ['planned', 'active', 'on_hold', 'completed', 'cancelled'] as const;
export const statusLabel = (s?: string | null) => String(s || 'planned').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Next order number across ALL orders, e.g. ORD-0007. Only a suggestion: the person can type another. */
export async function nextOrderNumber(): Promise<string> {
  const { data } = await supabase.from('b2g_projects' as any).select('order_number').not('order_number', 'is', null).limit(5000);
  let max = 0;
  for (const r of (data as any[]) || []) {
    const n = Number(String(r.order_number).match(/(\d+)\s*$/)?.[1]);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `ORD-${String(max + 1).padStart(4, '0')}`;
}

export type WorkStatus = 'pending' | 'in_progress' | 'completed';
/** Work status (collection dashboard) and order status (order card) are one thing: changing either keeps both in step. */
export function workStatusPatch(next: WorkStatus, currentStatus?: string | null) {
  return {
    work_completed: next,
    work_completed_at: next === 'completed' ? today() : null,
    status: next === 'completed' ? 'completed' : next === 'in_progress' ? 'active' : currentStatus === 'completed' ? 'planned' : currentStatus || 'planned',
  };
}
export function statusPatch(status: string, current: { work_completed?: string | null }) {
  if (status === 'completed') return { status, work_completed: 'completed', work_completed_at: today() };
  if (current.work_completed === 'completed') return { status, work_completed: 'in_progress', work_completed_at: null };
  return { status };
}

/** What is still unsettled when an order is marked completed. */
export const completionWarning = (name: string, customerDue: number, vendorDue: number) =>
  `Mark “${name}” as completed?\n\nCompleting an order only means the work is done. It does NOT settle any money:\n• Still to collect from the client: ${money(customerDue)} (stays on the Collection dashboard until receipts are recorded)\n• Still to pay to vendors: ${money(vendorDue)}\n\nContinue?`;

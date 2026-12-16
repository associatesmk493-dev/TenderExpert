/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/exhaustive-deps */
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Pencil, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useReasonPrompt } from '@/components/ReasonDialog';
import { logDeletion } from '@/lib/deletionLog';
import { writeWithFallback, skippedMessage } from '@/lib/writeWithFallback';
import { money } from '@/lib/orders';

type Kind = 'quotation' | 'milestone' | 'receipt' | 'expense';
type Field = { key: string; label: string; type?: 'text' | 'number' | 'date' | 'select' | 'textarea'; options?: string[] };

const MODES = ['bank_transfer', 'upi', 'cheque', 'cash', 'card', 'other'];
const FIELDS: Record<Kind, Field[]> = {
  quotation: [
    { key: 'subtotal', label: 'Quotation value (before GST)', type: 'number' },
    { key: 'status', label: 'Status', type: 'select', options: ['draft', 'sent', 'viewed', 'accepted', 'rejected', 'expired'] },
    { key: 'valid_until', label: 'Valid until', type: 'date' },
    { key: 'revision_reason', label: 'Note / revision reason', type: 'textarea' },
  ],
  milestone: [
    { key: 'milestone_name', label: 'Payment name' },
    { key: 'amount', label: 'Amount (before GST)', type: 'number' },
    { key: 'due_date', label: 'Due date', type: 'date' },
    { key: 'invoice_number', label: 'Invoice number' },
  ],
  receipt: [
    { key: 'amount', label: 'Amount received', type: 'number' },
    { key: 'received_on', label: 'Date received', type: 'date' },
    { key: 'mode', label: 'Mode', type: 'select', options: MODES },
    { key: 'utr_ref', label: 'UTR / reference' },
  ],
  expense: [
    { key: 'vendor', label: 'Vendor' },
    { key: 'amount', label: 'Amount (before GST)', type: 'number' },
    { key: 'gst', label: 'GST', type: 'number' },
    { key: 'paid_on', label: 'Date', type: 'date' },
    { key: 'payment_status', label: 'Payment status', type: 'select', options: ['paid', 'pending'] },
    { key: 'due_date', label: 'Due date (if to be paid)', type: 'date' },
    { key: 'description', label: 'Description', type: 'textarea' },
  ],
};
const TABLE: Record<Kind, string> = { quotation: 'b2g_proposals', milestone: 'b2g_payment_milestones', receipt: 'b2g_payment_receipts', expense: 'b2g_expenses' };
const NUMERIC = new Set(['subtotal', 'amount', 'gst']);
const nice = (v: string) => String(v || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

// Every entry of one order, with Edit and Delete, so a wrong entry can always be corrected.
export default function OrderEntries({ order, leadId, onChanged }: { order: any; leadId: string; onChanged: () => void }) {
  const { toast } = useToast();
  const { askReason, reasonDialog } = useReasonPrompt();
  const [show, setShow] = useState(false);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [edit, setEdit] = useState<{ kind: Kind; row: any } | null>(null);
  const [form, setForm] = useState<any>({});
  const [saving, setSaving] = useState(false);
  const milestones: any[] = [...(order.b2g_payment_milestones || [])].sort((a, b) => Number(a.sequence_no) - Number(b.sequence_no));
  const quotes: any[] = [...(order.b2g_proposals || [])].sort((a, b) => Number(b.version || 1) - Number(a.version || 1));

  const loadEntries = async () => {
    const ids = milestones.map((m) => m.id);
    const [r, e] = await Promise.all([
      ids.length ? supabase.from('b2g_payment_receipts' as any).select('*').in('milestone_id', ids).order('received_on', { ascending: false }) : Promise.resolve({ data: [] as any[] }),
      supabase.from('b2g_expenses' as any).select('*').eq('project_id', order.id).order('paid_on', { ascending: false }),
    ]);
    setReceipts((r.data as any[]) || []); setExpenses((e.data as any[]) || []);
  };
  useEffect(() => { if (show) loadEntries(); }, [show, order.id, milestones.length, order.b2g_proposals?.length]);
  const refresh = () => { loadEntries(); onChanged(); };

  const begin = (kind: Kind, row: any) => {
    const next: any = {};
    for (const f of FIELDS[kind]) next[f.key] = row[f.key] ?? (f.key === 'payment_status' ? 'paid' : '');
    setForm(next); setEdit({ kind, row });
  };
  const save = async () => {
    if (!edit) return;
    const patch: any = {};
    for (const f of FIELDS[edit.kind]) {
      const v = form[f.key];
      patch[f.key] = NUMERIC.has(f.key) ? Number(v || 0) : f.type === 'date' ? v || null : typeof v === 'string' ? v.trim() || null : v;
    }
    if (edit.kind === 'expense' && (!patch.vendor || !(patch.amount > 0))) return toast({ title: 'Vendor and a positive amount are needed', variant: 'destructive' });
    if (edit.kind === 'receipt' && !(patch.amount > 0)) return toast({ title: 'Enter the amount received', variant: 'destructive' });
    if (edit.kind === 'milestone' && !patch.milestone_name) return toast({ title: 'Payment name is needed', variant: 'destructive' });
    if (edit.kind === 'quotation') patch.valid_until = patch.valid_until || null;
    setSaving(true);
    const { result, skipped } = await writeWithFallback((body) => supabase.from(TABLE[edit.kind] as any).update(body).eq('id', edit.row.id), patch);
    setSaving(false);
    if (result.error) return toast({ title: 'Not saved', description: result.error.message, variant: 'destructive' });
    toast({ title: 'Entry updated', description: skippedMessage(skipped) });
    setEdit(null); refresh();
  };

  const remove = async (kind: Kind, row: any, name: string) => {
    if (kind === 'milestone' && Number(row.amount_received) > 0) return toast({ title: 'This payment has receipts', description: 'Delete its receipts first, then delete the payment.', variant: 'destructive' });
    const reason = await askReason({ title: `Delete ${kind === 'milestone' ? 'payment' : kind} “${name}”?`, description: kind === 'receipt' ? 'The received amount of that payment is reduced automatically.' : 'This cannot be undone.', confirmLabel: 'Delete' });
    if (!reason) return;
    const { error } = await supabase.from(TABLE[kind] as any).delete().eq('id', row.id);
    if (error) return toast({ title: 'Could not delete', description: error.message, variant: 'destructive' });
    logDeletion(kind, `${order.project_name}: ${name}`, reason, leadId);
    toast({ title: 'Deleted' }); refresh();
  };

  const Row = ({ kind, row, title, sub, right }: { kind: Kind; row: any; title: string; sub?: string; right?: React.ReactNode }) => (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
      <div className="min-w-0"><p className="truncate text-sm font-medium">{title}</p>{sub && <p className="truncate text-[11px] text-muted-foreground">{sub}</p>}</div>
      <div className="flex shrink-0 items-center gap-1">{right}
        <Button size="icon" variant="ghost" className="h-7 w-7" title="Edit" onClick={() => begin(kind, row)}><Pencil className="h-3.5 w-3.5" /></Button>
        <Button size="icon" variant="ghost" className="h-7 w-7 text-rose-600" title="Delete" onClick={() => remove(kind, row, title)}><Trash2 className="h-3.5 w-3.5" /></Button>
      </div>
    </div>
  );
  const Group = ({ title, count, children, empty }: { title: string; count: number; children: React.ReactNode; empty: string }) => (
    <div><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title} ({count})</p>
      <div className="space-y-1.5">{count ? children : <p className="text-xs text-muted-foreground">{empty}</p>}</div></div>
  );
  const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN') : 'no date');

  return (
    <div className="mt-3 border-t pt-2">
      {reasonDialog}
      <button type="button" className="flex items-center gap-1 text-xs font-medium text-primary hover:underline" onClick={() => setShow((s) => !s)}>
        {show ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}{show ? 'Hide entries' : 'View, edit or delete entries'}
      </button>
      {show && (
        <div className="mt-3 space-y-4">
          <Group title="Quotations" count={quotes.length} empty="No quotation yet. Use the Quotation button above to record the one you sent.">
            {quotes.map((q) => <Row key={q.id} kind="quotation" row={q} title={`${q.proposal_number || 'Quotation'} · ${money(Number(q.subtotal))}`} sub={`Version ${q.version || 1} · valid ${fmt(q.valid_until)}`} right={<Badge variant="secondary">{nice(q.status)}</Badge>} />)}
          </Group>
          <Group title="Payment schedule (payment terms)" count={milestones.length} empty="No payment schedule.">
            {milestones.map((m) => <Row key={m.id} kind="milestone" row={m} title={`${m.milestone_name}${m.percentage ? ` (${Number(m.percentage)}%)` : ''} · ${money(Number(m.amount) + Number(m.gst_amount))}`} sub={`Due ${fmt(m.due_date)} · received ${money(Number(m.amount_received))}${m.invoice_number ? ` · ${m.invoice_number}` : ''}`} right={<Badge variant="secondary">{nice(m.status)}</Badge>} />)}
          </Group>
          <Group title="Receipts from client" count={receipts.length} empty="No money received yet.">
            {receipts.map((r) => <Row key={r.id} kind="receipt" row={r} title={money(Number(r.amount))} sub={`${fmt(r.received_on)} · ${nice(r.mode)}${r.utr_ref ? ` · ${r.utr_ref}` : ''} · ${milestones.find((m) => m.id === r.milestone_id)?.milestone_name || ''}`} />)}
          </Group>
          <Group title="Expenses and vendor payments" count={expenses.length} empty="No expenses recorded.">
            {expenses.map((x) => <Row key={x.id} kind="expense" row={x} title={`${x.vendor} · ${money(Number(x.amount) + Number(x.gst || 0))}`} sub={`${fmt(x.paid_on)}${x.description ? ` · ${x.description}` : ''}${x.payment_status === 'pending' && x.due_date ? ` · due ${fmt(x.due_date)}` : ''}`} right={<Badge className={x.payment_status === 'pending' ? 'bg-amber-100 text-amber-800 hover:bg-amber-100' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-100'}>{x.payment_status === 'pending' ? 'To be paid' : 'Paid'}</Badge>} />)}
          </Group>
        </div>
      )}
      <Dialog open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit {edit?.kind === 'milestone' ? 'payment' : edit?.kind}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            {edit && FIELDS[edit.kind].map((f) => (
              <label key={f.key} className="block text-xs font-medium text-muted-foreground">{f.label}
                {f.type === 'select' ? (
                  <Select value={form[f.key] || ''} onValueChange={(v) => setForm({ ...form, [f.key]: v })}>
                    <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>{f.options!.map((o) => <SelectItem key={o} value={o}>{f.key === 'payment_status' ? (o === 'pending' ? 'To be paid' : 'Paid') : nice(o)}</SelectItem>)}</SelectContent>
                  </Select>
                ) : f.type === 'textarea' ? (
                  <Textarea className="mt-1" rows={2} value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                ) : (
                  <Input className="mt-1" type={f.type || 'text'} min={f.type === 'number' ? '0' : undefined} value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                )}
              </label>
            ))}
          </div>
          <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

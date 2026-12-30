/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/exhaustive-deps */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Banknote,
  FileText,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
} from "lucide-react";
import OrderEntries from "@/components/OrderEntries";
import { useReasonPrompt } from "@/components/ReasonDialog";
import { logDeletion } from "@/lib/deletionLog";
import { writeWithFallback, skippedMessage } from "@/lib/writeWithFallback";
import { ORDER_STATUS, PAYMENT_MODELS, buildSchedule, completionWarning, money, nextOrderNumber, payLabel, statusLabel, statusPatch } from "@/lib/orders";
const nice = (v: string) =>
  v?.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const blankOrder = {
  order_number: "",
  project_name: "",
  scope: "",
  payment_model: "80_20",
  contract_value: "",
  gst_rate: "18",
  estimated_cost: "",
  start_date: "",
  target_completion_date: "",
  expected_close_date: "",
};
function GstSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger><SelectValue /></SelectTrigger>
      <SelectContent>
        {Array.from(new Set(["0", "5", "12", "18", "28", value])).map((r) => <SelectItem key={r} value={r}>{r === "0" ? "No GST" : `GST ${r}%`}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
function ScheduleHint({ value, rate, advance }: { value: number; rate: number; advance: number }) {
  const total = value * (1 + rate / 100);
  return (
    <p className="text-xs text-muted-foreground">
      Total with GST: <b>{money(total)}</b>
      {advance > 0 && ` · follows the lead's terms: ${advance}% (${money((total * advance) / 100)}) first`}
    </p>
  );
}
export default function LeadOrdersManager({
  leadId,
  organizationName,
}: {
  leadId: string;
  organizationName: string;
}) {
  const { user } = useAuth(),
    { toast } = useToast();
  const [orders, setOrders] = useState<any[]>([]),
    [pnl, setPnl] = useState<any[]>([]),
    [open, setOpen] = useState(false),
    [form, setForm] = useState(blankOrder),
    [action, setAction] = useState<{ type: string; order: any } | null>(null),
    [actionForm, setActionForm] = useState<any>({}),
    [editing, setEditing] = useState<any | null>(null),
    [editForm, setEditForm] = useState<any>(blankOrder),
    [expenses, setExpenses] = useState<any[]>([]),
    [terms, setTerms] = useState({ gst: "18", advance: 0 });
  const { askReason, reasonDialog } = useReasonPrompt();
  const load = () =>
    Promise.all([
      supabase
        .from("b2g_projects" as any)
        .select("*,b2g_payment_milestones(*)")
        .eq("lead_id", leadId)
        .order("created_at", { ascending: false }),
      supabase
        .from("b2g_project_pnl" as any)
        .select("*")
        .eq("lead_id", leadId),
      supabase.from("b2g_proposals" as any).select("*").eq("lead_id", leadId),
      supabase.from("b2g_expenses" as any).select("project_id,amount,gst,payment_status").not("project_id", "is", null).limit(5000),
    ]).then(([o, p, q, x]) => {
      setExpenses((x.data as any[]) || []);
      // Quotations are matched to orders here, so the count never depends on a database embed.
      const quotes: any[] = (q.data as any[]) || [];
      setOrders((o.data || []).map((order: any) => ({ ...order, b2g_proposals: quotes.filter((x) => x.project_id === order.id) })));
      setPnl(p.data || []);
    });
  useEffect(() => {
    load();
  }, [leadId]);
  // GST rate and payment terms agreed on the lead are what a new order starts with.
  const loadTerms = async () => {
    const { data } = await supabase.from("b2g_leads" as any).select("*").eq("id", leadId).single();
    const lead = data as any;
    const next = { gst: String(Number(lead?.proposal_gst_rate ?? 18)), advance: Number(lead?.advance_percent) || 0 };
    setTerms(next);
    setForm((f) => ({ ...f, gst_rate: next.gst, payment_model: next.advance ? "milestone" : f.payment_model }));
  };
  useEffect(() => {
    if (open) loadTerms();
  }, [open, leadId]);
  // Order numbers are suggested automatically (next ORD-number across all orders); the person can still change it.
  useEffect(() => {
    if (open && !form.order_number) nextOrderNumber().then((n) => setForm((f) => (f.order_number ? f : { ...f, order_number: n })));
  }, [open]);

  const figures = (order: any) => {
    const ms = order.b2g_payment_milestones || [];
    const invoice = ms.reduce((s: number, m: any) => s + Number(m.amount) + Number(m.gst_amount), 0);
    const received = ms.reduce((s: number, m: any) => s + Number(m.amount_received), 0);
    const vendorDue = expenses.filter((e) => e.project_id === order.id && e.payment_status === "pending").reduce((s, e) => s + Number(e.amount) + Number(e.gst || 0), 0);
    return { invoice, received, customerDue: Math.max(0, invoice - received), vendorDue };
  };

  // Older orders were marked finished only in the collection dashboard (work status), so treat those as completed here too.
  const shownStatus = (o: any): string => (o.work_completed === "completed" && ["planned", "active", "on_hold"].includes(o.status) ? "completed" : o.status || "planned");
  const changeStatus = async (order: any, status: string) => {
    if (status === shownStatus(order)) return;
    if (status === "completed") {
      const f = figures(order);
      if (!window.confirm(completionWarning(order.project_name, f.customerDue, f.vendorDue))) return;
    }
    const { error } = await supabase.from("b2g_projects" as any).update(statusPatch(status, order)).eq("id", order.id);
    if (error) return toast({ title: "Status not changed", description: error.message, variant: "destructive" });
    toast({ title: `Order marked ${statusLabel(status).toLowerCase()}` });
    load();
  };

  const beginEdit = (order: any) => {
    loadTerms();
    setEditForm({
      order_number: order.order_number || "", project_name: order.project_name || "", scope: order.scope || "", payment_model: order.payment_model,
      contract_value: String(order.contract_value ?? ""), gst_rate: String(Number(order.gst_rate ?? 18)), estimated_cost: String(order.estimated_cost ?? ""), start_date: order.start_date || "",
      target_completion_date: order.target_completion_date || "", expected_close_date: order.expected_close_date || "",
    });
    setEditing(order);
  };
  const saveEdit = async () => {
    if (!editing) return;
    const f = editForm, o = editing, fig = figures(o);
    const patch = {
      order_number: f.order_number.trim() || null, project_name: f.project_name.trim(), scope: f.scope || null, payment_model: f.payment_model,
      contract_value: Number(f.contract_value || 0), gst_rate: Number(f.gst_rate), estimated_cost: Number(f.estimated_cost || 0),
      start_date: f.start_date || null, target_completion_date: f.target_completion_date || null, expected_close_date: f.expected_close_date || null,
    };
    const scheduleChanged = patch.payment_model !== o.payment_model || patch.contract_value !== Number(o.contract_value) || patch.gst_rate !== Number(o.gst_rate ?? 18) || patch.start_date !== (o.start_date || null) || patch.target_completion_date !== (o.target_completion_date || null);
    const { result, skipped } = await writeWithFallback((body) => supabase.from("b2g_projects" as any).update(body).eq("id", o.id), patch);
    if (result.error) return toast({ title: "Order not saved", description: /order_number|duplicate|unique/i.test(result.error.message) ? "Another order of this client already uses that order number." : result.error.message, variant: "destructive" });
    let note = skippedMessage(skipped);
    if (scheduleChanged) {
      if (fig.received > 0) note = "Order saved. The payment schedule was left as it is because money has already been received; edit it under “View, edit or delete entries”.";
      else {
        // Nothing received yet, so the payment schedule can safely be rebuilt from the new value and terms.
        await supabase.from("b2g_payment_milestones" as any).delete().eq("project_id", o.id);
        const failed = await buildSchedule({ ...patch, id: o.id }, terms.advance);
        note = failed ? `Order saved, but the payment schedule could not be rebuilt: ${failed}` : "Payment schedule rebuilt from the new value, GST and terms.";
      }
    }
    setEditing(null);
    toast({ title: "Order updated", description: note });
    load();
  };

  const deleteOrder = async (order: any) => {
    const f = figures(order);
    if (f.received > 0) return toast({ title: "This order has payments received", description: "Delete those receipts first (View, edit or delete entries), or mark the order Cancelled instead.", variant: "destructive" });
    const quoteCount = (order.b2g_proposals || []).length, expenseCount = expenses.filter((e) => e.project_id === order.id).length;
    const reason = await askReason({ title: `Delete order “${order.project_name}”?`, description: `Its payment schedule${quoteCount ? `, ${quoteCount} quotation(s)` : ""}${expenseCount ? ` and ${expenseCount} expense(s)` : ""} will be deleted too. This cannot be undone.`, confirmLabel: "Delete order" });
    if (!reason) return;
    await supabase.from("b2g_proposals" as any).delete().eq("project_id", order.id);
    await supabase.from("b2g_expenses" as any).delete().eq("project_id", order.id);
    const { error } = await supabase.from("b2g_projects" as any).delete().eq("id", order.id);
    if (error) return toast({ title: "Order not deleted", description: error.message, variant: "destructive" });
    logDeletion("order", `${order.project_name} (${order.order_number || "no number"})`, reason, leadId);
    toast({ title: "Order deleted" });
    load();
  };

  const createOrder = async () => {
    const { data, error } = await supabase
      .from("b2g_projects" as any)
      .insert({
        ...form,
        lead_id: leadId,
        contract_value: Number(form.contract_value || 0),
        gst_rate: Number(form.gst_rate),
        estimated_cost: Number(form.estimated_cost || 0),
        start_date: form.start_date || null,
        target_completion_date: form.target_completion_date || null,
        expected_close_date: form.expected_close_date || null,
        created_by: user?.id,
      })
      .select("id")
      .single();
    if (error)
      return toast({
        title: "Order not created",
        description: error.message,
        variant: "destructive",
      });
    const failed = await buildSchedule(
      {
        id: (data as any).id,
        payment_model: form.payment_model,
        contract_value: Number(form.contract_value || 0),
        gst_rate: Number(form.gst_rate),
        start_date: form.start_date || null,
        target_completion_date: form.target_completion_date || null,
      },
      terms.advance,
    );
    setOpen(false);
    setForm(blankOrder);
    toast(failed ? { title: "Order created without a payment schedule", description: failed, variant: "destructive" } : { title: "Order and payment schedule created" });
    load();
  };
  const begin = (type: string, order: any) => {
    setAction({ type, order });
    setActionForm(
      type === "quotation"
        ? { subtotal: "", status: "sent", valid_until: "", revision_reason: "" }
        : type === "receipt"
          ? {
              milestone_id: order.b2g_payment_milestones?.[0]?.id || "",
              amount: "",
              received_on: new Date().toISOString().slice(0, 10),
              mode: "bank_transfer",
              utr_ref: "",
            }
          : {
              category_id: "",
              vendor: "",
              amount: "",
              gst: "",
              paid_on: new Date().toISOString().slice(0, 10),
              description: "",
              payment_status: "paid",
              due_date: "",
            },
    );
  };
  const saveAction = async () => {
    if (!action) return;
    let result: any;
    let skippedNote: string | undefined;
    if (action.type === "quotation") {
      const previous = [...(action.order.b2g_proposals || [])].sort(
        (a, b) => b.version - a.version,
      )[0];
      result = await supabase
        .from("b2g_proposals" as any)
        .insert({
          lead_id: leadId,
          project_id: action.order.id,
          proposal_number: `${action.order.order_number || "ORD"}-Q${(previous?.version || 0) + 1}`,
          subject: `Quotation — ${action.order.project_name}`,
          scope: action.order.scope || action.order.project_name,
          payment_model: action.order.payment_model,
          subtotal: Number(actionForm.subtotal || 0),
          status: actionForm.status,
          valid_until: actionForm.valid_until || null,
          version: (previous?.version || 0) + 1,
          supersedes_id: previous?.id || null,
          revision_reason: actionForm.revision_reason || null,
          sent_at:
            actionForm.status === "sent" ? new Date().toISOString() : null,
          submitted_at:
            actionForm.status === "sent" ? new Date().toISOString() : null,
          created_by: user?.id,
        });
    } else if (action.type === "receipt") {
      // A milestone cannot take more than it is worth. If the client paid a little more than the
      // selected milestone is still due, the extra goes to the next milestones instead of failing.
      const paid = Number(actionForm.amount);
      if (!(paid > 0))
        return toast({ title: "Enter the amount received", variant: "destructive" });
      const all: any[] = [...(action.order.b2g_payment_milestones || [])].sort(
        (a, b) => Number(a.sequence_no || 0) - Number(b.sequence_no || 0),
      );
      const start = Math.max(0, all.findIndex((m) => m.id === actionForm.milestone_id));
      const order = [...all.slice(start), ...all.slice(0, start)];
      const due = (m: any) =>
        Math.max(0, Number(m.amount) + Number(m.gst_amount || 0) - Number(m.amount_received || 0));
      let left = paid;
      const parts: { milestone: any; amount: number }[] = [];
      for (const m of order) {
        if (left <= 0.005) break;
        const take = Math.min(left, due(m));
        if (take > 0) {
          parts.push({ milestone: m, amount: Math.round(take * 100) / 100 });
          left -= take;
        }
      }
      if (left > 0.5 || !parts.length)
        return toast({
          title: "Receipt is more than what is due",
          description: `This order has only ${money(paid - left)} left to collect across its milestones. Reduce the amount, or add a milestone for the extra ${money(left)} first.`,
          variant: "destructive",
        });
      result = await supabase.from("b2g_payment_receipts" as any).insert(
        parts.map((p) => ({
          ...actionForm,
          milestone_id: p.milestone.id,
          amount: p.amount,
          created_by: user?.id,
        })),
      );
      if (!result.error && parts.length > 1)
        skippedNote = `Split across ${parts.map((p) => `${p.milestone.milestone_name} (${money(p.amount)})`).join(" and ")}.`;
    } else {
      // "To be paid" needs the latest database update; without it the expense is still saved (as paid).
      const saved = await writeWithFallback(
        (body) => supabase.from("b2g_expenses" as any).insert(body),
        {
          ...actionForm,
          due_date: actionForm.due_date || null,
          project_id: action.order.id,
          category_id: null,
          amount: Number(actionForm.amount),
          gst: Number(actionForm.gst || 0),
          created_by: user?.id,
        },
      );
      result = saved.result;
      skippedNote = skippedMessage(saved.skipped);
    }
    if (result.error)
      return toast({
        title: "Not saved",
        description: result.error.message,
        variant: "destructive",
      });
    setAction(null);
    toast({ title: "Commercial record saved", description: skippedNote });
    load();
  };
  return (
    <Card className="border-0 shadow-sm">
      <CardContent className="p-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="font-bold text-lg">Orders & commercials</h2>
            <p className="text-xs text-muted-foreground">
              All orders, quotations, payments, expenses and profitability for {organizationName}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={load}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4 mr-1" />
                  New order
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create another order</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      placeholder="Order number"
                      value={form.order_number}
                      onChange={(e) =>
                        setForm({ ...form, order_number: e.target.value })
                      }
                    />
                    <Input
                      placeholder="Order / project name"
                      value={form.project_name}
                      onChange={(e) =>
                        setForm({ ...form, project_name: e.target.value })
                      }
                    />
                  </div>
                  <Textarea
                    placeholder="Scope of work"
                    value={form.scope}
                    onChange={(e) =>
                      setForm({ ...form, scope: e.target.value })
                    }
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <Select
                      value={form.payment_model}
                      onValueChange={(v) =>
                        setForm({ ...form, payment_model: v })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PAYMENT_MODELS.map((v) => (
                          <SelectItem key={v} value={v}>
                            {payLabel(v)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      placeholder="Order value (before GST)"
                      value={form.contract_value}
                      onChange={(e) =>
                        setForm({ ...form, contract_value: e.target.value })
                      }
                    />
                    <GstSelect value={form.gst_rate} onChange={(v) => setForm({ ...form, gst_rate: v })} />
                    <Input
                      type="number"
                      placeholder="Estimated cost"
                      value={form.estimated_cost}
                      onChange={(e) =>
                        setForm({ ...form, estimated_cost: e.target.value })
                      }
                    />
                    <Input
                      type="date"
                      title="Expected close"
                      value={form.expected_close_date}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          expected_close_date: e.target.value,
                        })
                      }
                    />
                    <Input
                      type="date"
                      title="Start date"
                      value={form.start_date}
                      onChange={(e) =>
                        setForm({ ...form, start_date: e.target.value })
                      }
                    />
                    <Input
                      type="date"
                      title="Target completion"
                      value={form.target_completion_date}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          target_completion_date: e.target.value,
                        })
                      }
                    />
                  </div>
                  <ScheduleHint value={Number(form.contract_value || 0)} rate={Number(form.gst_rate)} advance={form.payment_model === "milestone" ? terms.advance : 0} />
                  <Button
                    className="w-full"
                    disabled={!form.project_name || !form.contract_value}
                    onClick={createOrder}
                  >
                    Create order
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>
        <div className="space-y-3 mt-5">
          {orders.map((order, index) => {
            const financial =
              pnl.find((row) => row.project_id === order.id) || {};
            const milestones = order.b2g_payment_milestones || [],
              { invoice, received, vendorDue } = figures(order),
              proposals = order.b2g_proposals || [],
              latestQuote = [...proposals].sort((a: any, b: any) => Number(b.version || 1) - Number(a.version || 1))[0];
            return (
              <div key={order.id} className="rounded-2xl border p-4">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">#{orders.length - index}</span>
                      <h3 className="font-bold">{order.project_name}</h3>
                      <Badge variant="secondary">
                        {order.order_number || "No order no."}
                      </Badge>
                      <Select value={shownStatus(order)} onValueChange={(v) => changeStatus(order, v)}>
                        <SelectTrigger className="h-7 w-32 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {ORDER_STATUS.map((s) => <SelectItem key={s} value={s}>{statusLabel(s)}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Payment terms: {payLabel(order.payment_model)} · expected close{" "}
                      {order.expected_close_date || "not set"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => begin("quotation", order)}
                    >
                      <FileText className="h-3.5 w-3.5 mr-1" />
                      Quotation
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!milestones.length}
                      onClick={() => begin("receipt", order)}
                    >
                      <Banknote className="h-3.5 w-3.5 mr-1" />
                      Receipt
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => begin("expense", order)}
                    >
                      <Receipt className="h-3.5 w-3.5 mr-1" />
                      Expense
                    </Button>
                    <Button size="sm" variant="ghost" title="Edit this order" onClick={() => beginEdit(order)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" className="text-rose-600" title="Delete this order" onClick={() => deleteOrder(order)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <div className={`grid grid-cols-2 gap-3 mt-4 ${vendorDue > 0 ? "md:grid-cols-6" : "md:grid-cols-5"}`}>
                  <Stat
                    label="Order value"
                    value={money(order.contract_value)}
                  />
                  <Stat label="Invoiced" value={money(invoice)} />
                  <Stat label="Received" value={money(received)} />
                  <Stat
                    label="Outstanding"
                    value={money(Math.max(0, invoice - received))}
                  />
                  {vendorDue > 0 && <Stat label="Vendor payable" value={money(vendorDue)} />}
                  <Stat
                    label="Margin"
                    value={`${money(financial.margin_amount)} (${financial.margin_pct || 0}%)`}
                  />
                </div>
                <div className="mt-3 text-xs text-muted-foreground">
                  {proposals.length} quotation version(s) · {milestones.length}{" "}
                  payment milestone(s)
                </div>
                {latestQuote ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Latest quotation: <b>{money(Number(latestQuote.subtotal))}</b> ({nice(latestQuote.status)})
                    {Math.abs(Number(latestQuote.subtotal) - Number(order.contract_value)) > 1 && (
                      <span className="text-amber-700"> · differs from the order value {money(Number(order.contract_value))}</span>
                    )}
                  </p>
                ) : (
                  <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    No quotation is recorded for this order yet. Press <b>Quotation</b> above to add the one you sent, so the quoted value and the order value can be compared.
                  </p>
                )}
                {shownStatus(order) === "completed" && (figures(order).customerDue > 0 || vendorDue > 0) && (
                  <p className="mt-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">
                    Order completed, but money is still open: {money(figures(order).customerDue)} to collect from the client{vendorDue > 0 ? `, ${money(vendorDue)} to pay to vendors` : ""}.
                  </p>
                )}
                <OrderEntries order={order} leadId={leadId} onChanged={load} />
              </div>
            );
          })}
          {!orders.length && (
            <div className="rounded-xl bg-slate-50 py-10 text-center text-sm text-muted-foreground">
              No orders yet. Use “New order” when this client places an order.
            </div>
          )}
        </div>
        <Dialog open={!!action} onOpenChange={(v) => !v && setAction(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {action ? nice(action.type) : ""} —{" "}
                {action?.order?.project_name}
              </DialogTitle>
            </DialogHeader>
            {action?.type === "quotation" ? (
              <div className="space-y-3">
                <Input
                  type="number"
                  placeholder="Quotation value"
                  value={actionForm.subtotal || ""}
                  onChange={(e) =>
                    setActionForm({ ...actionForm, subtotal: e.target.value })
                  }
                />
                <Select
                  value={actionForm.status}
                  onValueChange={(v) =>
                    setActionForm({ ...actionForm, status: v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[
                      "draft",
                      "sent",
                      "viewed",
                      "accepted",
                      "rejected",
                      "expired",
                    ].map((v) => (
                      <SelectItem key={v} value={v}>
                        {nice(v)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="date"
                  value={actionForm.valid_until || ""}
                  onChange={(e) =>
                    setActionForm({
                      ...actionForm,
                      valid_until: e.target.value,
                    })
                  }
                />
                <Textarea
                  placeholder="Revision reason"
                  value={actionForm.revision_reason || ""}
                  onChange={(e) =>
                    setActionForm({
                      ...actionForm,
                      revision_reason: e.target.value,
                    })
                  }
                />
              </div>
            ) : action?.type === "receipt" ? (
              <div className="space-y-3">
                <Select
                  value={actionForm.milestone_id || ""}
                  onValueChange={(v) =>
                    setActionForm({ ...actionForm, milestone_id: v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Payment milestone" />
                  </SelectTrigger>
                  <SelectContent>
                    {action.order.b2g_payment_milestones?.map((m: any) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.milestone_name} —{" "}
                        {money(
                          Number(m.amount) +
                            Number(m.gst_amount) -
                            Number(m.amount_received),
                        )}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="number"
                  placeholder="Amount received"
                  value={actionForm.amount || ""}
                  onChange={(e) =>
                    setActionForm({ ...actionForm, amount: e.target.value })
                  }
                />
                <Input
                  type="date"
                  value={actionForm.received_on || ""}
                  onChange={(e) =>
                    setActionForm({
                      ...actionForm,
                      received_on: e.target.value,
                    })
                  }
                />
                <Input
                  placeholder="UTR / reference"
                  value={actionForm.utr_ref || ""}
                  onChange={(e) =>
                    setActionForm({ ...actionForm, utr_ref: e.target.value })
                  }
                />
              </div>
            ) : (
              <div className="space-y-3">
                <Input
                  placeholder="Vendor"
                  value={actionForm.vendor || ""}
                  onChange={(e) =>
                    setActionForm({ ...actionForm, vendor: e.target.value })
                  }
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    type="number"
                    placeholder="Expense amount"
                    value={actionForm.amount || ""}
                    onChange={(e) =>
                      setActionForm({ ...actionForm, amount: e.target.value })
                    }
                  />
                  <Input
                    type="number"
                    placeholder="GST"
                    value={actionForm.gst || ""}
                    onChange={(e) =>
                      setActionForm({ ...actionForm, gst: e.target.value })
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Select
                    value={actionForm.payment_status || "paid"}
                    onValueChange={(v) => setActionForm({ ...actionForm, payment_status: v })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="paid">Already paid to vendor</SelectItem>
                      <SelectItem value="pending">To be paid (vendor balance)</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    type="date"
                    title="Due date, if to be paid"
                    disabled={(actionForm.payment_status || "paid") !== "pending"}
                    value={actionForm.due_date || ""}
                    onChange={(e) => setActionForm({ ...actionForm, due_date: e.target.value })}
                  />
                </div>
                <Textarea
                  placeholder="Expense description"
                  value={actionForm.description || ""}
                  onChange={(e) =>
                    setActionForm({
                      ...actionForm,
                      description: e.target.value,
                    })
                  }
                />
              </div>
            )}
            <Button onClick={saveAction}>
              Save {action ? nice(action.type) : ""}
            </Button>
          </DialogContent>
        </Dialog>
        {reasonDialog}
        <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit order</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Input placeholder="Order number" value={editForm.order_number} onChange={(e) => setEditForm({ ...editForm, order_number: e.target.value })} />
                <Input placeholder="Order / project name" value={editForm.project_name} onChange={(e) => setEditForm({ ...editForm, project_name: e.target.value })} />
              </div>
              <Textarea placeholder="Scope of work" value={editForm.scope} onChange={(e) => setEditForm({ ...editForm, scope: e.target.value })} />
              <div className="grid grid-cols-2 gap-3">
                <Select value={editForm.payment_model} onValueChange={(v) => setEditForm({ ...editForm, payment_model: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAYMENT_MODELS.map((v) => <SelectItem key={v} value={v}>{payLabel(v)}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Input type="number" placeholder="Order value (before GST)" value={editForm.contract_value} onChange={(e) => setEditForm({ ...editForm, contract_value: e.target.value })} />
                <GstSelect value={editForm.gst_rate} onChange={(v) => setEditForm({ ...editForm, gst_rate: v })} />
                <Input type="number" placeholder="Estimated cost" value={editForm.estimated_cost} onChange={(e) => setEditForm({ ...editForm, estimated_cost: e.target.value })} />
                <Input type="date" title="Expected close" value={editForm.expected_close_date} onChange={(e) => setEditForm({ ...editForm, expected_close_date: e.target.value })} />
                <Input type="date" title="Start date" value={editForm.start_date} onChange={(e) => setEditForm({ ...editForm, start_date: e.target.value })} />
                <Input type="date" title="Target completion" value={editForm.target_completion_date} onChange={(e) => setEditForm({ ...editForm, target_completion_date: e.target.value })} />
              </div>
              <p className="text-xs text-muted-foreground">
                If nothing has been received yet, changing the value, payment terms or dates rebuilds the payment schedule automatically.
              </p>
              <Button className="w-full" disabled={!editForm.project_name || !editForm.contract_value} onClick={saveEdit}>
                Save order
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <p className="font-bold text-sm">{value}</p>
      <p className="text-[10px] text-muted-foreground">{label}</p>
    </div>
  );
}

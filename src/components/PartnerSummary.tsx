/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { ChevronDown, Handshake } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { money } from '@/lib/orders';

interface Row { partner: string; leads: number; orders: number; value: number; spent: number }
const WON = ['completed', 'final_payment_received', 'order_received', 'order_conversion'];

// Partner by partner: how many leads each brought, what they turned into, and what was spent on those orders.
export default function PartnerSummary({ leads, onPick }: { leads: any[]; onPick: (partner: string) => void }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<(Row & { won: number })[]>([]);

  useEffect(() => {
    if (!open) return;
    (async () => {
      const mine = leads.filter((l) => String(l.collaboration_partner || '').trim());
      const ids = mine.map((l) => l.id);
      const { data: projects } = ids.length ? await supabase.from('b2g_projects' as any).select('id,lead_id,contract_value,status').in('lead_id', ids) : { data: [] };
      const live = ((projects as any[]) || []).filter((p) => p.status !== 'cancelled');
      const { data: expenses } = live.length ? await supabase.from('b2g_expenses' as any).select('project_id,amount,gst').in('project_id', live.map((p) => p.id)) : { data: [] };
      const by: Record<string, Row & { won: number }> = {};
      for (const l of mine) {
        const name = String(l.collaboration_partner).trim(), key = name.toLowerCase();
        const r = (by[key] ||= { partner: name, leads: 0, won: 0, orders: 0, value: 0, spent: 0 });
        r.leads++;
        if (l.closure_outcome === 'completed' || l.closure_outcome === 'next_phase' || (WON.includes(l.stage) && !l.lost_reason)) r.won++;
        for (const p of live.filter((x) => x.lead_id === l.id)) {
          r.orders++; r.value += Number(p.contract_value || 0);
          r.spent += ((expenses as any[]) || []).filter((e) => e.project_id === p.id).reduce((s, e) => s + Number(e.amount || 0) + Number(e.gst || 0), 0);
        }
      }
      setRows(Object.values(by).sort((a, b) => b.leads - a.leads));
    })();
  }, [open, leads]);

  return (
    <Card className="mb-4 border-0 shadow-sm">
      <CardContent className="p-4">
        <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen((v) => !v)}>
          <span className="flex items-center gap-2 font-bold"><Handshake className="h-4 w-4 text-primary" />Collaboration partners</span>
          <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (rows.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No partner recorded yet. Choose lead source "Collaboration" on a lead and fill "Collaboration with".</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground"><tr><th className="py-1 text-left">Partner</th><th className="text-right">Leads</th><th className="text-right">Won</th><th className="text-right">Orders</th><th className="text-right">Order value</th><th className="text-right">Spent</th><th className="text-right">Left after expenses</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.partner} className="border-t">
                  <td className="py-2"><button type="button" className="font-medium hover:underline" onClick={() => onPick(r.partner)}>{r.partner}</button></td>
                  <td className="text-right">{r.leads}</td><td className="text-right">{r.won}</td><td className="text-right">{r.orders}</td>
                  <td className="text-right">{money(r.value)}</td><td className="text-right">{money(r.spent)}</td><td className="text-right font-semibold">{money(r.value - r.spent)}</td>
                </tr>
              ))}</tbody>
            </table>
            <p className="mt-2 text-xs text-muted-foreground">Click a partner to see their leads. "Spent" is the expenses recorded on orders of those leads.</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

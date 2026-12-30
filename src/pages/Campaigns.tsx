/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/exhaustive-deps */
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { Pencil, ArrowLeft, Building2, ChevronRight, Download, Megaphone, MapPin, Phone, Search, ThumbsUp, Trash2, Undo2, Upload, Users } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { logDeletion } from '@/lib/deletionLog';
import { NEW_STAGES, QUALIFIED_STAGE } from '@/lib/leadOptions';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

interface Campaign {
  name: string;
  count: number;
  interested: number;
  latest: string | null;
}

const PAGE_SIZE = 50;
const FILTERS = [
  ['all', 'All'],
  ['interested', 'Interested'],
  ['na', 'NA'],
] as const;

const colorPalette = ['#6366f1', '#f59e0b', '#10b981', '#ef4444', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#84cc16'];
const getColor = (name: string) => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return colorPalette[Math.abs(hash) % colorPalette.length];
};
const clean = (value: string) => value.replace(/[%,()*\\]/g, ' ').trim();

const Campaigns = () => {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const selected = params.get('campaign');

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [leads, setLeads] = useState<any[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [leadSearch, setLeadSearch] = useState('');
  const [leadLoading, setLeadLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'campaign' } | { kind: 'lead'; lead: any } | null>(null);
  const [keepInterested, setKeepInterested] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [editLead, setEditLead] = useState<any>(null);
  const [editForm, setEditForm] = useState<Record<string, string>>({});
  const [savingEdit, setSavingEdit] = useState(false);
  const EDIT_FIELDS: [string, string][] = [['organization_name', 'Company'], ['contact_name', 'Contact person'], ['phone', 'Phone'], ['email', 'Email'], ['city', 'City'], ['state', 'State'], ['industry', 'Industry']];
  const openEditLead = (lead: any) => { setEditLead(lead); setEditForm(Object.fromEntries(EDIT_FIELDS.map(([key]) => [key, lead[key] || '']))); };
  const saveEditLead = async () => {
    if (!editLead) return;
    if (!editForm.organization_name?.trim()) return toast({ title: 'Enter the company name', variant: 'destructive' });
    setSavingEdit(true);
    const patch = Object.fromEntries(EDIT_FIELDS.map(([key]) => [key, editForm[key]?.trim() || null]));
    const { error } = await supabase.from('b2g_leads' as any).update(patch).eq('id', editLead.id);
    setSavingEdit(false);
    if (error) return toast({ title: 'Could not save', description: error.message, variant: 'destructive' });
    setLeads((current) => current.map((row) => (row.id === editLead.id ? { ...row, ...patch } : row)));
    setEditLead(null);
    toast({ title: 'Lead updated' });
  };

  useEffect(() => {
    if (!user) return;
    const fetchCampaigns = async () => {
      setLoading(true);
      // The database returns at most 1000 rows per request, so read the campaign tags page by page —
      // otherwise only the first few campaigns (the ones with the most rows) would show up.
      const PAGE = 1000;
      const run = async (columns: string) => {
        const all: any[] = [];
        for (let from = 0; from < 200000; from += PAGE) {
          let q = supabase.from('b2g_leads' as any).select(columns).not('campaign_name', 'is', null).neq('campaign_name', '').order('id').range(from, from + PAGE - 1);
          if (!isAdmin) q = q.eq('assigned_to', user.id);
          const page: any = await q;
          if (page.error) return { error: page.error, data: null as any[] | null };
          all.push(...(page.data ?? []));
          if ((page.data ?? []).length < PAGE) break;
        }
        return { error: null, data: all };
      };
      let result: any = await run('id, campaign_name, created_at, campaign_interested');
      if (result.error) result = await run('id, campaign_name, created_at');
      if (result.error) {
        toast({ title: 'Failed to load campaigns', description: result.error.message, variant: 'destructive' });
        setLoading(false);
        return;
      }
      const map: Record<string, Campaign> = {};
      for (const row of result.data ?? []) {
        const key = row.campaign_name as string;
        if (!map[key]) map[key] = { name: key, count: 0, interested: 0, latest: null };
        map[key].count += 1;
        if (row.campaign_interested) map[key].interested += 1;
        if (!map[key].latest || (row.created_at && row.created_at > map[key].latest!)) map[key].latest = row.created_at;
      }
      setCampaigns(Object.values(map).sort((a, b) => b.count - a.count));
      setLoading(false);
    };
    fetchCampaigns();
  }, [user, isAdmin, selected === null]);


  useEffect(() => {
    if (!user) return;
    const fetchCampaigns = async () => {
      setLoading(true);
      // The database returns at most 1000 rows per request, so read the campaign tags page by page —
      // otherwise only the first few campaigns (the ones with the most rows) would show up.
      const PAGE = 1000;
      const run = async (columns: string) => {
        const all: any[] = [];
        for (let from = 0; from < 200000; from += PAGE) {
          let q = supabase.from('b2g_leads' as any).select(columns).not('campaign_name', 'is', null).neq('campaign_name', '').order('id').range(from, from + PAGE - 1);
          if (!isAdmin) q = q.eq('assigned_to', user.id);
          const page: any = await q;
          if (page.error) return { error: page.error, data: null as any[] | null };
          all.push(...(page.data ?? []));
          if ((page.data ?? []).length < PAGE) break;
        }
        return { error: null, data: all };
      };
      let result: any = await run('id, campaign_name, created_at, campaign_interested');
      if (result.error) result = await run('id, campaign_name, created_at');
      if (result.error) {
        toast({ title: 'Failed to load campaigns', description: result.error.message, variant: 'destructive' });
        setLoading(false);
        return;
      }
      const map: Record<string, Campaign> = {};
      for (const row of result.data ?? []) {
        const key = row.campaign_name as string;
        if (!map[key]) map[key] = { name: key, count: 0, interested: 0, latest: null };
        map[key].count += 1;
        if (row.campaign_interested) map[key].interested += 1;
        if (!map[key].latest || (row.created_at && row.created_at > map[key].latest!)) map[key].latest = row.created_at;
      }
      setCampaigns(Object.values(map).sort((a, b) => b.count - a.count));
      setLoading(false);
    };
    fetchCampaigns();
  }, [user, isAdmin, selected === null]);

  // Export every lead of one campaign (or of all campaigns) in the same columns the import sheet uses,
  // so the file can be edited and imported back.
  const [exporting, setExporting] = useState(false);
  const exportLeads = async (campaign: string | null) => {
    if (!user) return;
    setExporting(true);
    const rows: any[] = [];
    for (let from = 0; from < 200000; from += 1000) {
      let q = supabase.from('b2g_leads' as any).select('*').not('campaign_name', 'is', null).neq('campaign_name', '').order('created_at', { ascending: false }).range(from, from + 999);
      if (campaign) q = q.eq('campaign_name', campaign);
      if (!isAdmin) q = q.eq('assigned_to', user.id);
      const { data, error } = await q;
      if (error) {
        setExporting(false);
        toast({ title: 'Export failed', description: error.message, variant: 'destructive' });
        return;
      }
      rows.push(...((data as any[]) || []));
      if ((data || []).length < 1000) break;
    }
    if (!rows.length) {
      setExporting(false);
      toast({ title: 'Nothing to export yet' });
      return;
    }
    const realPhone = (value: string) => (String(value || '').startsWith('NOPHONE_') ? '' : String(value || ''));
    const extra = (lead: any, i: number) => (Array.isArray(lead.contacts) ? lead.contacts[i] : null) || {};
    const header = [
      'campaign_name', 'organization_name', 'contact_person', 'designation', 'phone', 'email', 'website', 'gst_number', 'industry', 'address', 'city', 'state',
      'pipeline', 'services', 'heat', 'proposal_value', 'gst_rate', 'expected_close_date', 'next_follow_up_date', 'boq_link', 'event_name', 'notes',
      'contact2_name', 'contact2_designation', 'contact2_phone', 'contact2_email', 'contact3_name', 'contact3_designation', 'contact3_phone', 'contact3_email', 'campaign_status',
    ];
    const body = rows.map((lead) => [
      lead.campaign_name, lead.organization_name, lead.contact_name, lead.contact_designation, realPhone(lead.phone), lead.email, lead.website, lead.gst_number, lead.industry, lead.address, lead.city, lead.state,
      lead.pipeline, Array.isArray(lead.service_interest) ? lead.service_interest.join(', ') : '', lead.heat, lead.proposal_value || '', lead.proposal_gst_rate ?? '',
      lead.expected_close_date ? String(lead.expected_close_date).slice(0, 10) : '', lead.next_follow_up_at ? String(lead.next_follow_up_at).slice(0, 10) : '', lead.boq_link, lead.event_name, lead.notes,
      extra(lead, 0).name, extra(lead, 0).designation, extra(lead, 0).phone, extra(lead, 0).email, extra(lead, 1).name, extra(lead, 1).designation, extra(lead, 1).phone, extra(lead, 1).email,
      lead.campaign_interested ? 'Interested' : lead.campaign_na ? 'NA' : 'Pending',
    ].map((value) => (value === null || value === undefined ? '' : String(value))));
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet([header, ...body]);
    sheet['!cols'] = header.map((name) => ({ wch: Math.max(16, name.length + 2) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Campaign leads');
    XLSX.writeFile(book, `${(campaign || 'all-campaigns').replace(/[^\w-]+/g, '_')}.xlsx`);
    setExporting(false);
    toast({ title: `${rows.length} leads exported` });
  };

  // Delete one lead of the campaign, or the whole campaign (in batches, so large campaigns do not time out).
  const confirmDelete = async () => {
    if (!deleteTarget || !user || !selected || deleteReason.trim().length < 3) return;
    setDeleting(true);
    if (deleteTarget.kind === 'lead') {
      const { error } = await supabase.from('b2g_leads' as any).delete().eq('id', deleteTarget.lead.id);
      setDeleting(false);
      if (error) return toast({ title: 'Could not delete', description: error.message, variant: 'destructive' });
      logDeletion('lead', deleteTarget.lead.organization_name, deleteReason.trim(), deleteTarget.lead.id);
      setLeads((current) => current.filter((lead) => lead.id !== deleteTarget.lead.id));
      setDeleteReason('');
      setDeleteTarget(null);
      toast({ title: 'Lead deleted' });
      return;
    }
    let removed = 0;
    for (let round = 0; round < 500; round++) {
      let pick = supabase.from('b2g_leads' as any).select('id').eq('campaign_name', selected).limit(500);
      if (keepInterested) pick = pick.eq('campaign_interested', false);
      if (!isAdmin) pick = pick.eq('assigned_to', user.id);
      const { data: batch, error: pickError } = await pick;
      if (pickError) {
        setDeleting(false);
        return toast({ title: 'Could not delete the campaign', description: pickError.message, variant: 'destructive' });
      }
      const ids = ((batch as any[]) || []).map((row) => row.id);
      if (!ids.length) break;
      const { error } = await supabase.from('b2g_leads' as any).delete().in('id', ids);
      if (error) {
        setDeleting(false);
        return toast({ title: `Stopped after ${removed} leads`, description: error.message, variant: 'destructive' });
      }
      removed += ids.length;
      if (ids.length < 500) break;
    }
    setDeleting(false);
    logDeletion('campaign', `${selected} (${removed} leads)`, deleteReason.trim());
    setDeleteReason('');
    setDeleteTarget(null);
    toast({ title: `${removed} lead${removed === 1 ? '' : 's'} deleted`, description: keepInterested ? 'Leads marked Interested were kept.' : undefined });
    setLeads([]);
    setParams({});
  };

  const loadLeads = async (reset: boolean) => {
    if (!selected || !user) return;
    setLeadLoading(true);
    const from = reset ? 0 : leads.length;
    let q = supabase
      .from('b2g_leads' as any)
      .select('*')
      .eq('campaign_name', selected)
      .order('created_at', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (!isAdmin) q = q.eq('assigned_to', user.id);
    if (filter === 'interested') q = q.eq('campaign_interested', true);
    if (filter === 'na') q = q.eq('campaign_na', true);
    const term = clean(leadSearch);
    if (term) q = q.or(`organization_name.ilike.%${term}%,contact_name.ilike.%${term}%,phone.ilike.%${term}%`);
    const { data, error } = await q;
    setLeadLoading(false);
    if (error) {
      toast({
        title: 'Campaign leads could not load',
        description: /campaign_(interested|na)/.test(error.message) ? 'Run the latest database update (SQL) first.' : error.message,
        variant: 'destructive',
      });
      return;
    }
    const rows = (data as any[]) || [];
    setLeads(reset ? rows : [...leads, ...rows]);
    setHasMore(rows.length === PAGE_SIZE);
  };

  useEffect(() => {
    if (selected) loadLeads(true);
  }, [selected, filter, leadSearch, user, isAdmin]);

  // status: 'interested' | 'na' | 'pending'
  const setStatus = async (lead: any, status: 'interested' | 'na' | 'pending') => {
    const interested = status === 'interested';
    const patch: Record<string, any> = { campaign_interested: interested, campaign_na: status === 'na' };
    if (interested && NEW_STAGES.includes(lead.stage)) patch.stage = QUALIFIED_STAGE[lead.pipeline] || 'qualified_lead';
    setBusyId(lead.id);
    const { error } = await supabase.from('b2g_leads' as any).update(patch).eq('id', lead.id);
    setBusyId('');
    if (error) {
      toast({
        title: 'Could not update',
        description: /campaign_(interested|na)/.test(error.message) ? 'Run the latest database update (SQL) first.' : error.message,
        variant: 'destructive',
      });
      return;
    }
    if (interested) {
      void supabase.from('b2g_activities' as any).insert({
        lead_id: lead.id,
        activity_type: 'note',
        subject: 'Marked interested from campaign',
        description: `Campaign: ${lead.campaign_name}`,
        created_by: user?.id,
      });
    }
    toast({
      title: interested ? 'Added to Leads' : status === 'na' ? 'Marked NA' : 'Moved back to review',
      description: interested ? `${lead.organization_name} now appears in the Leads list.` : undefined,
    });
    setLeads((current) =>
      filter === 'all' ? current.map((row) => (row.id === lead.id ? { ...row, ...patch } : row)) : current.filter((row) => row.id !== lead.id),
    );
  };

  const filtered = campaigns.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()));
  const totalLeads = campaigns.reduce((sum, c) => sum + c.count, 0);

  if (selected) {
    const color = getColor(selected);
    return (
      <div className="max-w-lg mx-auto lg:max-w-4xl pb-24">
        <div className="px-5 pt-8 pb-4">
          <button onClick={() => setParams({})} className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
            <ArrowLeft className="h-4 w-4" />
            All campaigns
          </button>
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl flex items-center justify-center text-sm font-bold text-white shrink-0" style={{ backgroundColor: color }}>
              {selected.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold tracking-tight truncate">{selected}</h1>
              <p className="text-[14px] text-muted-foreground">Mark a lead “Interested” to move it into your Leads list.</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" size="icon" disabled={exporting} onClick={() => exportLeads(selected)} title="Export this campaign" aria-label="Export this campaign">
                <Download className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" onClick={() => navigate(`/import?campaign=${encodeURIComponent(selected)}`)} title="Import into this campaign" aria-label="Import into this campaign">
                <Upload className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="icon" className="text-destructive hover:text-destructive" onClick={() => { setKeepInterested(true); setDeleteReason(''); setDeleteTarget({ kind: 'campaign' }); }} title="Delete this campaign" aria-label="Delete this campaign">
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div className="relative mt-4">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search name, contact or phone…" value={leadSearch} onChange={(e) => setLeadSearch(e.target.value)} className="pl-10 h-11 rounded-xl bg-card" />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {FILTERS.map(([key, label]) => (
              <Button key={key} size="sm" variant={filter === key ? 'default' : 'outline'} onClick={() => setFilter(key)}>
                {label}
              </Button>
            ))}
          </div>
        </div>

        <div className="px-4 grid gap-3 lg:grid-cols-2">
          {leads.map((lead) => (
            <Card key={lead.id} className="border-0 shadow-sm">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-bold truncate flex items-center gap-1.5">
                      <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
                      {lead.organization_name}
                    </h3>
                    <p className="text-sm text-muted-foreground truncate">
                      {[lead.contact_name, lead.industry].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {lead.campaign_interested && <Badge className="shrink-0 bg-emerald-100 text-emerald-700 hover:bg-emerald-100">In Leads</Badge>}
                  {lead.campaign_na && <Badge variant="secondary" className="shrink-0">NA</Badge>}
                  <Button size="icon" variant="ghost" className="-mt-1 h-8 w-8 shrink-0 text-muted-foreground" onClick={() => openEditLead(lead)} title="Edit this lead" aria-label={`Edit ${lead.organization_name}`}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="icon" variant="ghost" className="-mr-1 -mt-1 h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive" onClick={() => { setDeleteReason(''); setDeleteTarget({ kind: 'lead', lead }); }} title="Delete this lead" aria-label={`Delete ${lead.organization_name}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {lead.phone && (
                    <span className="flex items-center gap-1">
                      <Phone className="h-3 w-3" />
                      {lead.phone}
                    </span>
                  )}
                  {(lead.city || lead.state) && (
                    <span className="flex items-center gap-1">
                      <MapPin className="h-3 w-3" />
                      {[lead.city, lead.state].filter(Boolean).join(', ')}
                    </span>
                  )}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {lead.campaign_interested ? (
                    <>
                      <Button size="sm" variant="outline" onClick={() => navigate(`/leads/${lead.id}`)}>
                        Open lead
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busyId === lead.id} onClick={() => setStatus(lead, 'pending')}>
                        <Undo2 className="h-3.5 w-3.5 mr-1" />
                        Remove from Leads
                      </Button>
                    </>
                  ) : lead.campaign_na ? (
                    <Button size="sm" variant="outline" disabled={busyId === lead.id} onClick={() => setStatus(lead, 'pending')}>
                      <Undo2 className="h-3.5 w-3.5 mr-1" />
                      Undo NA
                    </Button>
                  ) : (
                    <>
                      <Button size="sm" disabled={busyId === lead.id} onClick={() => setStatus(lead, 'interested')}>
                        <ThumbsUp className="h-3.5 w-3.5 mr-1.5" />
                        Interested
                      </Button>
                      <Button size="sm" variant="outline" disabled={busyId === lead.id} onClick={() => setStatus(lead, 'na')}>
                        NA
                      </Button>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
          {!leads.length && !leadLoading && (
            <div className="lg:col-span-2 rounded-2xl bg-white py-16 text-center text-sm text-muted-foreground">
              {filter === 'na' ? 'No leads marked NA.' : filter === 'interested' ? 'No interested leads yet.' : 'No leads found.'}
            </div>
          )}
        </div>
        <Dialog open={!!editLead} onOpenChange={(v) => !v && setEditLead(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Edit lead</DialogTitle></DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              {EDIT_FIELDS.map(([key, label]) => (
                <label key={key} className="block">
                  <span className="text-xs text-muted-foreground">{label}</span>
                  <Input className="mt-1" value={editForm[key] || ''} onChange={(e) => setEditForm({ ...editForm, [key]: e.target.value })} />
                </label>
              ))}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditLead(null)}>Cancel</Button>
              <Button disabled={savingEdit} onClick={saveEditLead}>{savingEdit ? 'Saving…' : 'Save'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {hasMore && (
          <div className="mt-4 text-center">
            <Button variant="outline" disabled={leadLoading} onClick={() => loadLeads(false)}>
              {leadLoading ? 'Loading…' : 'Load more'}
            </Button>
          </div>
        )}

        {hasMore && (
          <div className="mt-4 text-center">
            <Button variant="outline" disabled={leadLoading} onClick={() => loadLeads(false)}>
              {leadLoading ? 'Loading…' : 'Load more'}
            </Button>
          </div>
        )}

        <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && !deleting && setDeleteTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{deleteTarget?.kind === 'lead' ? 'Delete this lead?' : `Delete campaign “${selected}”?`}</AlertDialogTitle>
              <AlertDialogDescription>
                {deleteTarget?.kind === 'lead'
                  ? `${deleteTarget.lead.organization_name} will be deleted permanently, with its notes and follow-ups. This cannot be undone.`
                  : 'All leads in this campaign will be deleted permanently, with their notes and follow-ups. This cannot be undone.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <label className="block text-sm font-medium">
              Why?
              <Textarea rows={2} className="mt-1" maxLength={500} value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Write a short reason…" />
            </label>
            {deleteTarget?.kind === 'campaign' && (
              <label className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4" checked={keepInterested} onChange={(e) => setKeepInterested(e.target.checked)} />
                <span>
                  Keep the leads already marked <b>Interested</b> (they are in your Leads list)
                </span>
              </label>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={deleting || deleteReason.trim().length < 3}
                onClick={(event) => {
                  event.preventDefault();
                  confirmDelete();
                }}
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto lg:max-w-4xl">
      <div className="px-5 pt-8 pb-4">
        <div className="flex items-center gap-3 mb-1">
          <div className="h-10 w-10 rounded-2xl bg-primary/10 flex items-center justify-center">
            <Megaphone className="h-5 w-5 text-primary" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold text-foreground tracking-tight">Campaigns</h1>
            <p className="text-[14px] text-muted-foreground">
              {campaigns.length} campaigns · {totalLeads.toLocaleString('en-IN')} total leads
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" size="icon" disabled={exporting} onClick={() => exportLeads(null)} title="Export all campaign leads" aria-label="Export all campaign leads">
              <Download className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon" onClick={() => navigate('/import')} title="Import campaign leads" aria-label="Import campaign leads">
              <Upload className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <p className="mt-2 text-[13px] text-muted-foreground">Campaign leads stay here. Mark a lead “Interested” and it moves into the Leads list.</p>

        <div className="relative mt-4">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search campaign..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10 h-11 rounded-xl bg-card border-border/60 shadow-sm text-[15px]" />
        </div>
      </div>

      <div className="px-4 space-y-2.5 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-3 animate-in">
        {loading ? (
          Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-20 rounded-2xl bg-muted/50 animate-pulse" />)
        ) : filtered.length === 0 ? (
          <div className="col-span-2 text-center py-16">
            <div className="h-16 w-16 rounded-2xl bg-muted flex items-center justify-center mx-auto mb-4">
              <Megaphone className="h-7 w-7 text-muted-foreground" />
            </div>
            <p className="text-[15px] font-medium text-muted-foreground">No campaigns found</p>
            <p className="text-[13px] text-muted-foreground/70 mt-1">Import leads with a Sub-Category / Campaign Name to see them here</p>
          </div>
        ) : (
          filtered.map((campaign) => {
            const color = getColor(campaign.name);
            return (
              <button
                key={campaign.name}
                onClick={() => setParams({ campaign: campaign.name })}
                className="w-full text-left rounded-2xl p-4 card-interactive border border-border/20 bg-card/60 glass-subtle flex items-center gap-3"
              >
                <div className="h-12 w-12 rounded-xl flex items-center justify-center text-[15px] font-bold shrink-0 text-white" style={{ backgroundColor: color }}>
                  {campaign.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-[15px] text-foreground truncate">{campaign.name}</p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <Users className="h-3 w-3 text-muted-foreground shrink-0" />
                    <span className="text-[13px] text-muted-foreground">
                      {campaign.count.toLocaleString('en-IN')} lead{campaign.count !== 1 ? 's' : ''} · {campaign.interested.toLocaleString('en-IN')} interested
                    </span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full" style={{ backgroundColor: color + '18', color }}>
                    {campaign.count}
                  </span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground/40" />
                </div>
              </button>
            );
          })
        )}
      </div>

      {!loading && filtered.length > 0 && (
        <p className="text-[13px] text-muted-foreground text-center py-4">
          {filtered.length} campaign{filtered.length !== 1 ? 's' : ''}
        </p>
      )}
    </div>
  );
};

export default Campaigns;

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Link2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useReasonPrompt } from '@/components/ReasonDialog';
import { logDeletion } from '@/lib/deletionLog';

type Doc = { id: string; title: string; url: string };
const isUrl = (v: string) => /^https?:\/\/\S+$/i.test(v.trim());

// BOQ and documentation links, usable straight from the lead page: open, copy, add, rename, change, remove.
export default function LeadDocuments({ lead, onBoqSave }: { lead: any; onBoqSave: (url: string | null) => void }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const { askReason, reasonDialog } = useReasonPrompt();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [editing, setEditing] = useState<string | null>(null); // doc id, 'boq' or 'new'
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase.from('b2g_document_links' as any).select('id,title,url').eq('lead_id', lead.id).order('created_at');
    setDocs(((data as any[]) || []) as Doc[]);
  }, [lead.id]);
  useEffect(() => { load(); }, [load]);

  const copy = (link: string) => navigator.clipboard?.writeText(link).then(() => toast({ title: 'Link copied' }), () => toast({ title: 'Could not copy', variant: 'destructive' }));
  const start = (id: string, t = '', u = '') => { setEditing(id); setTitle(t); setUrl(u); };
  const stop = () => setEditing(null);

  const save = async () => {
    if (!isUrl(url)) return toast({ title: 'Enter a full link starting with https://', variant: 'destructive' });
    if (editing === 'boq') { onBoqSave(url.trim()); stop(); return; }
    const values = { title: title.trim() || 'Document', url: url.trim() };
    const res = editing === 'new'
      ? await supabase.from('b2g_document_links' as any).insert({ ...values, lead_id: lead.id, created_by: user?.id })
      : await supabase.from('b2g_document_links' as any).update(values).eq('id', editing!).eq('lead_id', lead.id);
    if (res.error) return toast({ title: 'Could not save the link', description: res.error.message, variant: 'destructive' });
    stop(); load();
  };
  const remove = async (d: Doc) => {
    const reason = await askReason({ title: `Remove “${d.title}”?`, description: 'Only the link is removed from this lead, not the file in Drive.', confirmLabel: 'Remove' });
    if (!reason) return;
    const { error } = await supabase.from('b2g_document_links' as any).delete().eq('id', d.id).eq('lead_id', lead.id);
    if (error) return toast({ title: 'Could not remove', description: error.message, variant: 'destructive' });
    logDeletion('document_link', d.title, reason, lead.id);
    load();
  };

  const row = (id: string, label: string, link: string, onRemove?: () => void) => (
    <li key={id} className="rounded-xl border bg-white p-3">
      {editing === id ? (
        <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
          {id !== 'boq' ? <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" /> : <span className="self-center text-sm font-semibold">{label}</span>}
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://drive.google.com/…" autoFocus />
          <span className="flex gap-1"><Button size="icon" onClick={save} aria-label="Save link"><Check className="h-4 w-4" /></Button><Button size="icon" variant="ghost" onClick={stop} aria-label="Cancel"><X className="h-4 w-4" /></Button></span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{label}</p>
            <p className="truncate text-xs text-muted-foreground">{link}</p>
          </div>
          <Button asChild size="sm" variant="outline"><a href={link} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1 h-3.5 w-3.5" />Open</a></Button>
          <Button size="sm" variant="outline" onClick={() => copy(link)}><Copy className="mr-1 h-3.5 w-3.5" />Copy</Button>
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit ${label}`} onClick={() => start(id, label, link)}><Pencil className="h-4 w-4" /></Button>
          {onRemove && <Button size="icon" variant="ghost" className="h-8 w-8 text-rose-600" aria-label={`Remove ${label}`} onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>}
        </div>
      )}
    </li>
  );

  return (
    <Card className="border-0 shadow-sm">
      {reasonDialog}
      <CardContent className="p-5">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-bold"><Link2 className="h-4 w-4 text-primary" />BOQ & documents</h2>
            <p className="text-xs text-muted-foreground">Open, copy or change the links right here</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => start('new')}><Plus className="mr-1 h-4 w-4" />Add link</Button>
        </div>
        <ul className="space-y-2">
          {lead.boq_link ? row('boq', 'BOQ drive link', lead.boq_link, () => onBoqSave(null)) : (
            editing === 'boq' ? row('boq', 'BOQ drive link', '') : <li><button type="button" className="text-xs font-medium text-primary underline" onClick={() => start('boq')}>+ Add BOQ drive link</button></li>
          )}
          {docs.map((d) => row(d.id, d.title, d.url, () => remove(d)))}
          {editing === 'new' && (
            <li className="rounded-xl border bg-white p-3">
              <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (e.g. Company profile)" />
                <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://drive.google.com/…" autoFocus />
                <span className="flex gap-1"><Button size="icon" onClick={save} aria-label="Save link"><Check className="h-4 w-4" /></Button><Button size="icon" variant="ghost" onClick={stop} aria-label="Cancel"><X className="h-4 w-4" /></Button></span>
              </div>
            </li>
          )}
          {!lead.boq_link && !docs.length && editing === null && <li className="text-sm text-muted-foreground">No links yet.</li>}
        </ul>
      </CardContent>
    </Card>
  );
}

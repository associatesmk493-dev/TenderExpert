/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from '@/integrations/supabase/client';

// Finds leads that look like the one being added, so the same company is not entered twice. No AI, no cost.
const STOP = new Set(['pvt', 'private', 'ltd', 'limited', 'llp', 'inc', 'co', 'company', 'corp', 'corporation', 'the', 'and', 'india']);
export const normName = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((t) => t && !STOP.has(t)).join(' ');
export const normPhone = (v: unknown) => { const d = String(v ?? '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
export const normHost = (v: unknown) => { const t = String(v ?? '').trim().toLowerCase(); if (!t) return ''; try { return new URL(/^https?:\/\//.test(t) ? t : `https://${t}`).hostname.replace(/^www\./, ''); } catch { return ''; } };

export interface DuplicateHit { id: string; organization_name: string; reason: string; stage?: string }

/** Compares a candidate with the candidates already in the database; returns why each one looks like a repeat. */
export function matchDuplicates(candidate: { name?: string; phone?: string; email?: string; website?: string }, rows: any[]): DuplicateHit[] {
  const n = normName(candidate.name), p = normPhone(candidate.phone), e = String(candidate.email ?? '').trim().toLowerCase(), h = normHost(candidate.website);
  const out: DuplicateHit[] = [];
  for (const r of rows) {
    const why: string[] = [];
    if (n && normName(r.organization_name) === n) why.push('same company name');
    if (p && normPhone(r.phone) === p) why.push('same phone number');
    if (e && String(r.email ?? '').trim().toLowerCase() === e) why.push('same email');
    if (h && normHost(r.website) === h) why.push('same website');
    if (why.length) out.push({ id: r.id, organization_name: r.organization_name, reason: why.join(', '), stage: r.stage });
  }
  return out;
}

export async function findDuplicates(candidate: { name?: string; phone?: string; email?: string; website?: string }, ignoreId?: string): Promise<DuplicateHit[]> {
  const ors: string[] = [];
  const first = normName(candidate.name).split(' ')[0];
  if (first && first.length >= 3) ors.push(`organization_name.ilike.%${first.replace(/[%,()]/g, '')}%`);
  const p = normPhone(candidate.phone); if (p) ors.push(`phone.ilike.%${p}`);
  const e = String(candidate.email ?? '').trim().toLowerCase(); if (e && !/[,()]/.test(e)) ors.push(`email.ilike.${e}`);
  const h = normHost(candidate.website); if (h) ors.push(`website.ilike.%${h}%`);
  if (!ors.length) return [];
  const { data } = await supabase.from('b2g_leads' as any).select('id,organization_name,phone,email,website,stage').or(ors.join(',')).limit(100);
  return matchDuplicates(candidate, ((data as any[]) || []).filter((r) => r.id !== ignoreId)).slice(0, 5);
}

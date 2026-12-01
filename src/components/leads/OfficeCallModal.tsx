import React, { useMemo, useState } from 'react';
import { AlertTriangle, Flame, Loader2, PhoneCall, X } from 'lucide-react';
import type { LeadIntent, LeadSource, ResaleLead } from '../../types/crm';
import {
  RESALE_INTENT_OPTIONS,
  RESALE_KIND_OPTIONS,
  RESALE_LOCATION_OPTIONS,
  plotInterestToCategory,
} from '../../lib/resale';

interface OfficeCallModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingLeads?: ResaleLead[];
  onSaveLead: (
    lead: Omit<ResaleLead, 'id' | 'leadCode' | 'createdAt' | 'updatedAt' | 'callLogs' | 'visits'>
  ) => Promise<void> | void;
}

const SOURCES = [
  { id: 'Hoarding/Banner', label: 'Hoarding' },
  { id: 'Office Mobile', label: 'Office line' },
  { id: 'Walk-in', label: 'Walk-in' },
  { id: 'Phone Enquiry', label: 'Phone' },
  { id: 'WhatsApp', label: 'WhatsApp' },
  { id: 'JustDial', label: 'JustDial' },
] as const;

const SAGAR_ID = 'a342167a-c988-49cc-b304-29aed3fc81b4';

/**
 * Office Call / hotline capture — same job as Saraswati Nagri's hot-lead
 * receiver: name, number, source, and requirement in one screen, saved as a
 * hot lead assigned to the resale in-charge.
 */
export const OfficeCallModal: React.FC<OfficeCallModalProps> = ({
  isOpen,
  onClose,
  existingLeads = [],
  onSaveLead,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [source, setSource] = useState<string>('Office Mobile');
  const [intent, setIntent] = useState<string>(RESALE_INTENT_OPTIONS[0].value);
  const [kind, setKind] = useState('Flat');
  const [area, setArea] = useState('Besa');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const digits = phone.replace(/\D/g, '').slice(-10);
  const duplicate = useMemo(() => {
    if (digits.length < 10) return null;
    return existingLeads.find((l) => l.phone.replace(/\D/g, '').slice(-10) === digits) || null;
  }, [digits, existingLeads]);

  if (!isOpen) return null;

  const reset = () => {
    setName('');
    setPhone('');
    setNotes('');
    setError('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Caller ka naam daalna zaroori hai');
      return;
    }
    if (digits.length < 10) {
      setError('Valid 10-digit mobile number enter karein');
      return;
    }

    setSaving(true);
    try {
      await onSaveLead({
        name: name.trim(),
        phone: digits,
        whatsapp: digits,
        entity: 'Saraswati Nagri',
        intent: intent as LeadIntent,
        plotInterest: kind,
        propertyCategory: plotInterestToCategory(kind),
        bhkPreference: [],
        preferredLocalities: [area],
        budgetDisplay: 'Budget missing',
        timeline: 'immediate',
        source: source as LeadSource,
        priority: 'hot',
        stage: 'new',
        assignedTo: 'Sagar Madhukar kamble',
        assignedToId: SAGAR_ID,
        notes: notes.trim() || `Office call · ${source}`,
        interestedPropertyIds: [],
      });
      reset();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lead save nahi hui');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/50 backdrop-blur-sm">
      <form
        onSubmit={submit}
        className="bg-white w-full sm:max-w-lg max-h-[94dvh] sm:rounded-3xl rounded-t-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-orange-100 bg-gradient-to-r from-rose-600 via-orange-600 to-amber-500 text-white flex items-center gap-3 shrink-0">
          <div className="h-10 w-10 rounded-2xl bg-white/15 flex items-center justify-center">
            <Flame className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-black leading-tight">Office Call</h2>
            <p className="text-[11px] font-semibold text-white/85">Hot lead — turant Sagar sir ke naam par allot</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
            aria-label="Close office call"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold px-3 py-2 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          <div>
            <label className="text-[11px] font-black uppercase tracking-wide text-slate-500">Call kahan se aayi</label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {SOURCES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSource(s.id)}
                  className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer ${
                    source === s.id
                      ? 'bg-orange-600 text-white border-orange-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-orange-300'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-black uppercase tracking-wide text-slate-500">Naam *</label>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Caller name"
                className="mt-1 w-full p-2.5 text-sm font-medium border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
            <div>
              <label className="text-[11px] font-black uppercase tracking-wide text-slate-500">Mobile *</label>
              <input
                inputMode="numeric"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit number"
                className="mt-1 w-full p-2.5 text-sm font-medium border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          </div>

          {duplicate && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs">
              <p className="font-black text-amber-800">Yeh number pehle se hai</p>
              <p className="text-amber-700 mt-0.5">
                {duplicate.leadCode} · {duplicate.name} · {duplicate.rawStatus || duplicate.stage}
              </p>
            </div>
          )}

          <div>
            <label className="text-[11px] font-black uppercase tracking-wide text-slate-500">Looking for</label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {RESALE_INTENT_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setIntent(o.value)}
                  className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer ${
                    intent === o.value
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-black uppercase tracking-wide text-slate-500">Type</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className="mt-1 w-full p-2.5 text-sm font-medium border border-slate-200 rounded-xl bg-white cursor-pointer"
              >
                {RESALE_KIND_OPTIONS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-black uppercase tracking-wide text-slate-500">Area</label>
              <select
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="mt-1 w-full p-2.5 text-sm font-medium border border-slate-200 rounded-xl bg-white cursor-pointer"
              >
                {RESALE_LOCATION_OPTIONS.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-black uppercase tracking-wide text-slate-500">Call note</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Budget, timeline, kya bola..."
              className="mt-1 w-full p-2.5 text-sm font-medium border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
        </div>

        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
          <p className="text-[10px] font-bold text-slate-400 hidden sm:block">Priority: Hot · Resale desk</p>
          <button
            type="submit"
            disabled={saving}
            className="ml-auto inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-slate-900 text-white text-xs font-black hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PhoneCall className="w-3.5 h-3.5" />}
            Save hot lead
          </button>
        </div>
      </form>
    </div>
  );
};

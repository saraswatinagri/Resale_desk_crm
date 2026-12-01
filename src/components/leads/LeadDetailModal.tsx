import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  X,
  ArrowLeft,
  Phone,
  PhoneCall,
  MessageSquare,
  Calendar,
  Clock,
  MapPin,
  Sparkles,
  CheckCircle2,
  Send,
  Building2,
  FileText,
  History,
  Loader2,
  RefreshCw,
  Lock,
  Trash2,
  Edit3,
  ChevronDown,
  Flame,
  ArrowRight,
  GitCommitHorizontal,
  User,
} from 'lucide-react';
import {
  ResaleLead,
  ResaleProperty,
  LeadStage,
  CallLog,
  ScheduledVisit,
} from '../../types/crm';
import {
  buildPropertyPitchMessage,
  formatDateTime,
} from '../../utils/formatters';
import { getMatchingPropertiesForLead } from '../../utils/matcher';
import { LEAD_STAGES, SALES_AGENTS } from '../../data/constants';
import { categoryToPlotInterest, isResaleIntent, RESALE_INTENT_OPTIONS } from '../../lib/resale';
import { useAuth } from '../../lib/auth-context';
import { canUserCallLead, canUserDeleteLead } from '../../lib/lead-permissions';
import {
  buildLeadActivity,
  dayLabel,
  istTime,
  type LeadActivityInteraction,
} from '../../lib/lead-activity';
import {
  fetchLeadActivityFromSupabase,
  updateLeadFieldsInSupabase,
} from '../../services/supabaseDb';
import { toast } from '../../utils/toast';

interface LeadDetailModalProps {
  lead: ResaleLead | null;
  properties: ResaleProperty[];
  isOpen: boolean;
  onClose: () => void;
  onUpdateStage: (leadId: string, stage: LeadStage) => void;
  onAddCallLog: (leadId: string, log: Omit<CallLog, 'id' | 'date'>) => void;
  onScheduleVisit: (leadId: string, visit: Omit<ScheduledVisit, 'id'>) => void;
  onOpenWhatsAppChat?: (lead: ResaleLead, draft?: string) => void;
  onDeleteLead?: (leadId: string) => void;
  onReloadData?: () => void;
}

const ORDERED_STAGES: Array<{
  key: LeadStage;
  shortLabel: string;
  ctaLabel: string;
  nextStage?: LeadStage;
}> = [
  { key: 'new', shortLabel: 'New', ctaLabel: 'Contact Mark Karo', nextStage: 'contacted' },
  { key: 'contacted', shortLabel: 'Follow-up', ctaLabel: 'Site Visit Schedule Karo', nextStage: 'visit_scheduled' },
  { key: 'visit_scheduled', shortLabel: 'Site Visit', ctaLabel: 'Visit Done Mark Karo', nextStage: 'visit_done' },
  { key: 'visit_done', shortLabel: 'Visit ho gayi', ctaLabel: 'Negotiation Start Karo', nextStage: 'negotiation' },
  { key: 'negotiation', shortLabel: 'Negotiation', ctaLabel: 'Token Paid Mark Karo', nextStage: 'token_received' },
  { key: 'token_received', shortLabel: 'Token Paid', ctaLabel: 'Registry / Closed Mark Karo', nextStage: 'closed' },
  { key: 'closed', shortLabel: 'Registry', ctaLabel: 'Deal Converted' },
  { key: 'lost', shortLabel: 'Not Interested', ctaLabel: 'Reopen Follow-up', nextStage: 'contacted' },
];

function toDateTimeLocalDefault(iso?: string | null): string {
  try {
    if (iso) {
      const d = new Date(iso);
      if (Number.isFinite(d.getTime()) && d.getTime() > Date.now() - 86_400_000) {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      }
    }
  } catch {
    // Fallback to tomorrow 11:00 AM
  }
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setHours(11, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T11:00`;
}

function formatFollowUpChip(iso?: string): string {
  if (!iso) return 'Follow-up pending';
  try {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return iso;
    return `Agla ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })}`;
  } catch {
    return iso;
  }
}

function timelineLabel(timeline?: ResaleLead['timeline']): string {
  switch (timeline) {
    case 'immediate':
      return 'Immediate (Within 1 Month)';
    case '15_days':
      return 'Immediate (15 Days)';
    case '1_month':
      return 'Short-term (1–3 Months)';
    case '3_months':
      return 'Medium-term (3–6 Months)';
    default:
      return 'Exploring';
  }
}

function lookingForLabel(intent?: string): string {
  if (!intent) return 'Resale Inquiry';
  const hit = RESALE_INTENT_OPTIONS.find(
    (o) => o.value.toLowerCase() === intent.trim().toLowerCase()
  );
  return hit ? hit.label : intent;
}

export const LeadDetailModal: React.FC<LeadDetailModalProps> = ({
  lead,
  properties,
  isOpen,
  onClose,
  onUpdateStage,
  onAddCallLog,
  onScheduleVisit,
  onOpenWhatsAppChat,
  onDeleteLead,
  onReloadData,
}) => {
  const { user, profiles, isLiveSupabase } = useAuth();

  // Alerts & Modals
  const [callPermissionAlert, setCallPermissionAlert] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Inline Name & WhatsApp Editing
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [editingWa, setEditingWa] = useState(false);
  const [waDraft, setWaDraft] = useState('');
  const [savingWa, setSavingWa] = useState(false);
  const [togglingHot, setTogglingHot] = useState(false);

  // Left Column UI State
  const [showAllStages, setShowAllStages] = useState(false);
  const [pendingStage, setPendingStage] = useState<LeadStage | null>(null);
  const [stageRemark, setStageRemark] = useState('');
  const [showExtraDetails, setShowExtraDetails] = useState(false);
  const [deskSectionTab, setDeskSectionTab] = useState<'matches' | 'visits'>('matches');

  // Right Column: Update After Contact
  const [logType, setLogType] = useState<'call' | 'whatsapp' | 'note'>('note');
  const [callOutcome, setCallOutcome] = useState<CallLog['outcome']>('Interested');
  const [outcomeNote, setOutcomeNote] = useState('');
  const [nextFollowUpInput, setNextFollowUpInput] = useState('');
  const [savingContactLog, setSavingContactLog] = useState(false);

  // Right Column: Activity Feed
  const [isActivityOpen, setIsActivityOpen] = useState(true);
  const [showSystemRows, setShowSystemRows] = useState(false);
  const [activityRows, setActivityRows] = useState<LeadActivityInteraction[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);

  // Site Visit Quick Form
  const [selectedPropertyId, setSelectedPropertyId] = useState(properties[0]?.id || '');
  const [visitDate, setVisitDate] = useState(new Date().toISOString().split('T')[0]);
  const [visitTime, setVisitTime] = useState('11:00 AM');
  const [visitAgent, setVisitAgent] = useState(user?.fullName || SALES_AGENTS[0].name);

  const teamAgents = useMemo(() => {
    const list: string[] = [];
    if (user?.fullName) list.push(user.fullName);
    SALES_AGENTS.forEach((a) => {
      if (!list.includes(a.name)) list.push(a.name);
    });
    profiles.forEach((p) => {
      if (!list.includes(p.fullName)) list.push(p.fullName);
    });
    return list;
  }, [user, profiles]);

  useEffect(() => {
    if (!lead) return;
    setNameDraft(lead.name);
    setWaDraft(lead.whatsapp || lead.phone || '');
    setNextFollowUpInput(toDateTimeLocalDefault(lead.nextFollowUp));
    setEditingName(false);
    setEditingWa(false);
    setPendingStage(null);
    setStageRemark('');
    setShowAllStages(false);
  }, [lead?.id, lead?.nextFollowUp, lead?.name, lead?.whatsapp, lead?.phone]);

  useEffect(() => {
    if (!selectedPropertyId && properties[0]?.id) {
      setSelectedPropertyId(properties[0].id);
    }
  }, [properties, selectedPropertyId]);

  const loadActivity = useCallback(async () => {
    if (!lead) return;
    setLoadingActivity(true);
    try {
      if (isLiveSupabase) {
        const rows = await fetchLeadActivityFromSupabase(
          lead.id,
          lead.whatsapp || lead.phone,
          profiles
        );
        setActivityRows(rows);
      } else {
        const localRows: LeadActivityInteraction[] = [
          ...(lead.callLogs || []).map((c) => ({
            id: c.id,
            type: c.type || 'call',
            content: c.notes,
            outcome: c.outcome,
            created_at: c.date,
            actor_name: c.caller,
          })),
          ...(lead.visits || []).map((v) => ({
            id: v.id,
            type: 'site_visit',
            content: `${v.propertyTitle || 'Site Visit'} (${v.date} at ${v.time})`,
            outcome: v.status === 'completed' ? 'Site Visit Done' : 'Site Visit Scheduled',
            created_at: v.date ? `${v.date}T11:00:00+05:30` : lead.createdAt,
            actor_name: v.agent,
          })),
        ];
        setActivityRows(localRows);
      }
    } catch {
      setActivityRows([]);
    } finally {
      setLoadingActivity(false);
    }
  }, [lead, isLiveSupabase, profiles]);

  useEffect(() => {
    if (isOpen && lead) {
      loadActivity();
    }
  }, [isOpen, lead?.id, lead?.interactionCount, loadActivity]);

  const activityBundle = useMemo(() => buildLeadActivity(activityRows), [activityRows]);

  const matches = useMemo(
    () => (lead ? getMatchingPropertiesForLead(lead, properties) : []),
    [lead, properties]
  );

  if (!isOpen || !lead) return null;

  const { canCall, reason: callBlockedReason } = canUserCallLead(user, lead);

  const handleCall = () => {
    if (!canCall) {
      setCallPermissionAlert(callBlockedReason || 'Call permission restricted');
      setTimeout(() => setCallPermissionAlert(null), 5000);
      return;
    }
    window.location.href = `tel:${lead.phone}`;
  };

  const handleSaveName = async () => {
    const clean = nameDraft.trim();
    if (!clean) {
      toast.error('Client name cannot be empty');
      return;
    }
    setSavingName(true);
    try {
      if (isLiveSupabase) {
        const res = await updateLeadFieldsInSupabase(lead.id, { name: clean });
        if (res.error) throw new Error(res.error);
      }
      setEditingName(false);
      toast.success(`Name updated to "${clean}"`);
      onReloadData?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update name');
    } finally {
      setSavingName(false);
    }
  };

  const handleSaveWaNumber = async () => {
    const digits = waDraft.replace(/\D/g, '').slice(-10);
    if (digits.length < 10) {
      toast.error('Enter a valid 10-digit WhatsApp number');
      return;
    }
    setSavingWa(true);
    try {
      if (isLiveSupabase) {
        const res = await updateLeadFieldsInSupabase(lead.id, { whatsapp: digits });
        if (res.error) throw new Error(res.error);
      }
      setEditingWa(false);
      toast.success('WhatsApp number updated!');
      onReloadData?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update WhatsApp number');
    } finally {
      setSavingWa(false);
    }
  };

  const handleToggleHot = async () => {
    const nextPriority = lead.priority === 'hot' ? 'warm' : 'hot';
    const nextScoreLabel = nextPriority === 'hot' ? 'Hot' : 'Warm';
    setTogglingHot(true);
    try {
      if (isLiveSupabase) {
        const res = await updateLeadFieldsInSupabase(lead.id, { score_label: nextScoreLabel });
        if (res.error) throw new Error(res.error);
      }
      toast.success(nextPriority === 'hot' ? 'Lead marked as HOT!' : 'Lead updated to Warm');
      onReloadData?.();
    } catch (err: any) {
      toast.error(err?.message || 'Could not update lead priority');
    } finally {
      setTogglingHot(false);
    }
  };

  const handleSaveContactEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outcomeNote.trim() || savingContactLog) return;

    const chosenOutcome: CallLog['outcome'] =
      logType === 'call'
        ? callOutcome
        : logType === 'whatsapp'
        ? 'Message Logged'
        : 'Noted';

    setSavingContactLog(true);
    try {
      await onAddCallLog(lead.id, {
        caller: user?.fullName || SALES_AGENTS[0].name,
        notes: outcomeNote.trim(),
        outcome: chosenOutcome,
        type: logType,
        nextFollowUpDate: nextFollowUpInput || undefined,
      });
      setOutcomeNote('');
      await loadActivity();
    } finally {
      setSavingContactLog(false);
    }
  };

  const handleConfirmStageMove = async () => {
    if (!pendingStage) return;
    await onUpdateStage(lead.id, pendingStage);
    if (stageRemark.trim()) {
      await onAddCallLog(lead.id, {
        caller: user?.fullName || SALES_AGENTS[0].name,
        notes: `Stage moved to ${LEAD_STAGES.find((s) => s.key === pendingStage)?.label || pendingStage}: ${stageRemark.trim()}`,
        outcome: 'Noted',
        type: 'note',
        nextFollowUpDate: nextFollowUpInput || undefined,
      });
    }
    setPendingStage(null);
    setStageRemark('');
    await loadActivity();
  };

  const handleScheduleVisitSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prop = properties.find((p) => p.id === selectedPropertyId);
    await onScheduleVisit(lead.id, {
      propertyId: prop?.id,
      propertyTitle: prop?.title,
      propertyLocality: prop?.locality,
      date: visitDate,
      time: visitTime,
      agent: visitAgent,
      status: 'scheduled',
    });
    await loadActivity();
  };

  // Compute Horizontal Stage Stepper (exact Saraswati Nagri 5-step window + Step X / 8)
  const currentIdx = Math.max(0, ORDERED_STAGES.findIndex((s) => s.key === lead.stage));
  const currentStageMeta = ORDERED_STAGES[currentIdx] || ORDERED_STAGES[0];
  const prevStageMeta = currentIdx > 0 && lead.stage !== 'lost' ? ORDERED_STAGES[currentIdx - 1] : null;
  const ladderWithoutLost = ORDERED_STAGES.filter((s) => s.key !== 'lost');
  const stepIndexInLadder = Math.max(0, ladderWithoutLost.findIndex((s) => s.key === lead.stage));
  const journeyWindow =
    lead.stage === 'lost'
      ? []
      : ladderWithoutLost.slice(stepIndexInLadder, Math.min(stepIndexInLadder + 5, ladderWithoutLost.length));

  // Compute Next Action Guidance Banner ("AB YE KARO")
  const isResale = isResaleIntent(lead.intent);
  const nextActionTone =
    lead.stage === 'lost'
      ? { wrap: 'bg-slate-50 border-slate-200', icon: 'bg-slate-200 text-slate-600', title: 'Lead marked Not Interested', detail: 'Reopen follow-up anytime if client gets back in touch.' }
      : lead.stage === 'new' && (!lead.callLogs || lead.callLogs.length === 0)
      ? { wrap: 'bg-amber-50 border-amber-200', icon: 'bg-amber-100 text-amber-600', title: 'Pehla call ya WhatsApp karo', detail: 'Initial requirement aur visit timing confirm karein.' }
      : isResale
      ? {
          wrap: 'bg-emerald-50/80 border-emerald-200',
          icon: 'bg-emerald-100 text-emerald-600',
          title: 'Nagpur Properties Resale desk par hai',
          detail: 'Resale property inquiry — property match check karke WhatsApp pitch bhejo ya site visit fix karo.',
        }
      : {
          wrap: 'bg-violet-50 border-violet-200',
          icon: 'bg-violet-100 text-violet-600',
          title: `${currentStageMeta.shortLabel} stage active hai`,
          detail: 'Outcome log karke next follow-up set karein.',
        };

  const hasSeparateWa =
    lead.whatsapp &&
    lead.whatsapp.replace(/\D/g, '').slice(-10) !== lead.phone.replace(/\D/g, '').slice(-10);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-6xl max-h-[96vh] sm:max-h-[94vh] flex flex-col rounded-2xl sm:rounded-3xl bg-[#f8f9fc] border border-slate-200 shadow-2xl overflow-hidden text-xs">
        {/* ── TOP HEADER BAR (Matches crm.saraswatinagri.com/leads/[id]) ── */}
        <div className="px-4 sm:px-6 py-3 bg-white border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-900 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Leads par wapas</span>
            </button>
            <span className="text-slate-300">/</span>
            <span className="font-black text-slate-800 text-sm truncate max-w-[200px] sm:max-w-xs">
              {lead.name}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {onOpenWhatsAppChat && (
              <button
                type="button"
                onClick={() => onOpenWhatsAppChat(lead)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold text-xs transition-colors cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCall}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold text-xs transition-colors cursor-pointer ${
                canCall
                  ? 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200'
                  : 'bg-slate-100 text-slate-400 border-slate-200 opacity-75'
              }`}
              title={canCall ? 'Call client' : callBlockedReason}
            >
              {canCall ? <Phone className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span>Call</span>
            </button>

            {canUserDeleteLead(user) && onDeleteLead && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Delete karo</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              aria-label="Close lead window"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Call Permission Alert */}
        {callPermissionAlert && (
          <div className="mx-4 sm:mx-6 mt-3 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center justify-between gap-2">
            <span>{callPermissionAlert}</span>
            <button
              type="button"
              onClick={() => setCallPermissionAlert(null)}
              className="p-1 hover:bg-rose-100 rounded-lg text-rose-500 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* ── MAIN 2-COLUMN BODY (2/3 Left + 1/3 Right) ── */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* ═══ LEFT COLUMN (8/12) ═══ */}
            <div className="lg:col-span-8 space-y-4">
              {/* 1. HERO IDENTITY CARD */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5">
                <div className="flex items-start gap-3.5 sm:gap-4">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 text-white flex items-center justify-center font-black text-xl sm:text-2xl shadow-md shadow-purple-500/20 shrink-0">
                    {lead.name.charAt(0).toUpperCase()}
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    {/* Name + Code + Edit Name */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {!editingName ? (
                        <>
                          <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight truncate">
                            {lead.name}
                          </h2>
                          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                            {lead.leadCode}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setNameDraft(lead.name);
                              setEditingName(true);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[10px] font-bold cursor-pointer"
                          >
                            <Edit3 className="w-2.5 h-2.5" />
                            <span>Edit Name</span>
                          </button>
                        </>
                      ) : (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <input
                            type="text"
                            value={nameDraft}
                            onChange={(e) => setNameDraft(e.target.value)}
                            className="px-2.5 py-1 text-sm font-bold border border-purple-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={handleSaveName}
                            disabled={savingName}
                            className="px-2.5 py-1 rounded-lg bg-purple-600 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                          >
                            {savingName ? 'Saving…' : 'Save'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingName(false)}
                            className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 font-bold text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Phone & WhatsApp Row */}
                    <div className="flex items-center gap-2.5 flex-wrap text-xs">
                      <span className="inline-flex items-center gap-1 font-mono font-bold text-slate-700">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        {lead.phone}
                      </span>

                      {!editingWa ? (
                        <>
                          <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
                            <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                            {hasSeparateWa ? lead.whatsapp : 'Same as phone'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setWaDraft(lead.whatsapp || lead.phone);
                              setEditingWa(true);
                            }}
                            className="px-2 py-0.5 rounded-full bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[10px] font-bold cursor-pointer"
                          >
                            {hasSeparateWa ? 'Edit WA No' : '+ Add WA No'}
                          </button>
                        </>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="tel"
                            value={waDraft}
                            onChange={(e) => setWaDraft(e.target.value)}
                            placeholder="10-digit WhatsApp"
                            className="w-32 px-2 py-0.5 text-xs font-mono border border-emerald-300 rounded-lg bg-white"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={handleSaveWaNumber}
                            disabled={savingWa}
                            className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white font-bold text-[10px] cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingWa(false)}
                            className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 font-bold text-[10px] cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Priority, Mark Hot, Source & Meta Chips */}
                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                      <span
                        className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
                          lead.priority === 'hot'
                            ? 'bg-red-100 text-red-700'
                            : lead.priority === 'warm'
                            ? 'bg-orange-100 text-orange-700'
                            : 'bg-blue-100 text-blue-700'
                        }`}
                      >
                        {lead.priority === 'hot' ? '🔥 HOT' : lead.priority.toUpperCase()}
                      </span>

                      <button
                        type="button"
                        onClick={handleToggleHot}
                        disabled={togglingHot}
                        className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <Flame className="w-3 h-3 text-orange-500" />
                        <span>{lead.priority === 'hot' ? 'Unmark Hot' : 'Mark Hot'}</span>
                      </button>

                      <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {lead.source}
                      </span>

                      {typeof lead.aiScore === 'number' && (
                        <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200">
                          ✨ AI {lead.aiScore}%
                        </span>
                      )}
                    </div>

                    {/* Agla Follow-up & Location Chips */}
                    <div className="flex items-center gap-2 flex-wrap pt-0.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-slate-700">
                        <Calendar className="w-3 h-3 text-slate-500" />
                        {formatFollowUpChip(lead.nextFollowUp)}
                      </span>

                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-blue-700">
                        <MapPin className="w-3 h-3" />
                        {lead.preferredLocalities.join(', ') || 'Nagpur'}
                      </span>
                    </div>

                    {/* Owner Row */}
                    <div className="pt-1 flex items-center gap-2">
                      <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                        Owner
                      </span>
                      <div className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        <span>{lead.assignedTo || 'Sagar Madhukar kamble'}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. "AB YE KARO" NEXT ACTION GUIDANCE CARD */}
              <div
                className={`rounded-2xl border p-4 shadow-xs flex items-center gap-3.5 ${nextActionTone.wrap}`}
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${nextActionTone.icon}`}
                >
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-0.5">
                    Ab ye karo
                  </p>
                  <p className="text-sm font-black text-slate-800 leading-snug">
                    {nextActionTone.title}
                  </p>
                  <p className="text-[11px] font-medium text-slate-600 mt-0.5 leading-snug">
                    {nextActionTone.detail}
                  </p>
                </div>
                {onOpenWhatsAppChat && (
                  <button
                    type="button"
                    onClick={() => onOpenWhatsAppChat(lead)}
                    className="shrink-0 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] uppercase tracking-wide cursor-pointer shadow-xs"
                  >
                    Chat
                  </button>
                )}
              </div>

              {/* 3. "LEAD KA STAGE" HORIZONTAL STEPPER CARD */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Lead ka stage
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowAllStages((v) => !v)}
                    className="inline-flex items-center gap-1 text-[10px] font-black text-slate-500 hover:text-slate-800 uppercase tracking-widest cursor-pointer"
                  >
                    <span>
                      Step {lead.stage === 'lost' ? '—' : stepIndexInLadder + 1} / {ladderWithoutLost.length}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${showAllStages ? 'rotate-180' : ''}`}
                    />
                  </button>
                </div>

                {/* Horizontal Stepper Dots */}
                {journeyWindow.length > 0 && (
                  <div className="flex items-start pt-1">
                    {journeyWindow.map((st, idx) => (
                      <button
                        key={st.key}
                        type="button"
                        onClick={() => {
                          if (st.key !== lead.stage) setPendingStage(st.key);
                        }}
                        className="min-w-0 flex-1 text-left group cursor-pointer"
                      >
                        <div className="flex items-center">
                          <span
                            className={`relative z-10 h-3 w-3 shrink-0 rounded-full border-2 ${
                              idx === 0
                                ? 'border-purple-600 bg-purple-600 ring-4 ring-purple-100'
                                : idx === 1
                                ? 'border-purple-400 bg-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          />
                          {idx < journeyWindow.length - 1 && (
                            <span
                              className={`h-0.5 flex-1 ${
                                idx === 0 ? 'bg-purple-400' : 'bg-slate-200'
                              }`}
                            />
                          )}
                        </div>
                        <span
                          className={`mt-2 block pr-2 text-[10px] font-black leading-tight ${
                            idx === 0
                              ? 'text-slate-900'
                              : 'text-slate-400 group-hover:text-slate-700'
                          }`}
                        >
                          {st.shortLabel}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Primary CTA + Interested Nahi */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {currentStageMeta.nextStage && (
                    <button
                      type="button"
                      onClick={() => setPendingStage(currentStageMeta.nextStage!)}
                      className="inline-flex items-center gap-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white px-4 py-2.5 text-xs font-black uppercase tracking-wide shadow-sm shadow-purple-500/20 cursor-pointer transition-all"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>{currentStageMeta.ctaLabel}</span>
                    </button>
                  )}

                  {lead.stage !== 'lost' && lead.stage !== 'closed' && (
                    <button
                      type="button"
                      onClick={() => setPendingStage('lost')}
                      className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 hover:text-rose-600 text-slate-600 text-xs font-black uppercase tracking-wide transition-colors cursor-pointer"
                    >
                      Interested nahi
                    </button>
                  )}
                </div>

                {prevStageMeta && (
                  <button
                    type="button"
                    onClick={() => setPendingStage(prevStageMeta.key)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>Jaldi move ho gaya? Wapas {prevStageMeta.shortLabel} pe</span>
                  </button>
                )}

                {/* All Stage Pills Drawer */}
                {showAllStages && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-1.5">
                    {ORDERED_STAGES.map((st) => {
                      const isCurrent = st.key === lead.stage;
                      return (
                        <button
                          key={st.key}
                          type="button"
                          disabled={isCurrent}
                          onClick={() => setPendingStage(st.key)}
                          className={`px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wide transition-all ${
                            isCurrent
                              ? 'bg-purple-600 text-white shadow-xs cursor-default'
                              : 'bg-slate-100 text-slate-600 hover:bg-purple-50 hover:text-purple-700 cursor-pointer'
                          }`}
                        >
                          {st.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Stage Transition Confirmation Panel */}
                {pendingStage && (
                  <div className="mt-2 p-4 rounded-xl border border-purple-200 bg-purple-50/70 space-y-3 animate-in fade-in">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-black text-slate-800">
                        Move to {ORDERED_STAGES.find((s) => s.key === pendingStage)?.shortLabel}
                      </p>
                      <button
                        type="button"
                        onClick={() => setPendingStage(null)}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <textarea
                      rows={2}
                      value={stageRemark}
                      onChange={(e) => setStageRemark(e.target.value)}
                      placeholder="Short note about this stage update (optional)..."
                      className="w-full p-2.5 text-xs rounded-xl border border-purple-200 bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                    />

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingStage(null)}
                        className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-600 font-bold text-xs cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmStageMove}
                        className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-black text-xs cursor-pointer shadow-xs"
                      >
                        Confirm &amp; Save Stage
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 4. "LISTING REQUIREMENTS" GRID CARD (Exact Screenshot 2) */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      {isResale ? 'Listing Requirements' : 'Buyer Requirements'}
                    </h3>
                    <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
                      Captured requirement snapshot
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowExtraDetails((v) => !v)}
                    className="text-[10px] font-black uppercase tracking-wider text-slate-600 hover:text-purple-700 cursor-pointer"
                  >
                    {showExtraDetails ? 'Hide Extra Details' : 'Show Extra Details'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-100">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1">
                      <Building2 className="w-3 h-3" />
                      Looking For
                    </span>
                    <p className="text-sm font-black text-slate-800 mt-1">
                      {lookingForLabel(lead.intent)}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-100">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1">
                      <FileText className="w-3 h-3" />
                      Property Kind
                    </span>
                    <p className="text-sm font-black text-slate-800 mt-1">
                      {lead.plotInterest || categoryToPlotInterest(lead.propertyCategory)}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-100">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1">
                      <MapPin className="w-3 h-3" />
                      Property Area
                    </span>
                    <p className="text-sm font-black text-slate-800 mt-1">
                      {lead.preferredLocalities.join(', ') || 'Nagpur'}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-100">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      Budget
                    </span>
                    <p className="text-sm font-black text-emerald-700 mt-1">
                      {lead.budgetDisplay}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-100 sm:col-span-2">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Urgency
                    </span>
                    <p className="text-sm font-black text-slate-800 mt-1">
                      {timelineLabel(lead.timeline)}
                    </p>
                  </div>
                </div>

                {showExtraDetails && (
                  <div className="pt-2 border-t border-slate-100 space-y-2 text-xs text-slate-600">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <p>
                        <strong>BHK / Config:</strong> {lead.bhkPreference.join(', ') || 'Any'}
                      </p>
                      <p>
                        <strong>Registered:</strong> {formatDateTime(lead.createdAt)}
                      </p>
                    </div>
                    {lead.notes && (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 italic text-slate-700">
                        "{lead.notes}"
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 5. RESALE DESK MATCHES & SITE VISITS (Preserved cleanly) */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDeskSectionTab('matches')}
                      className={`px-3 py-1.5 rounded-xl font-black text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                        deskSectionTab === 'matches'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Matching Properties ({matches.length})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeskSectionTab('visits')}
                      className={`px-3 py-1.5 rounded-xl font-black text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                        deskSectionTab === 'visits'
                          ? 'bg-purple-100 text-purple-800'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Site Visits ({lead.visits?.length || 0})</span>
                    </button>
                  </div>
                </div>

                {deskSectionTab === 'matches' ? (
                  matches.length === 0 ? (
                    <div className="p-6 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200">
                      <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-1.5" />
                      <p className="text-xs font-bold text-slate-600">
                        No direct inventory match in {lead.preferredLocalities.join(', ')}.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {matches.slice(0, 6).map(({ property, score, reasons }) => (
                        <div
                          key={property.id}
                          className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/80 flex flex-col justify-between gap-2.5 hover:border-amber-300 transition-colors"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-white text-slate-700 border border-slate-200">
                                {property.locality}
                              </span>
                              <span
                                className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                                  score >= 80
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                                }`}
                              >
                                {score}% Match
                              </span>
                            </div>
                            <h4 className="text-xs font-black text-slate-800 line-clamp-1">
                              {property.title}
                            </h4>
                            <p className="text-xs font-black text-teal-700 mt-0.5">
                              {property.price}{' '}
                              <span className="font-medium text-slate-500">
                                · {property.areaSqFt} sq.ft ({property.bhk || property.category})
                              </span>
                            </p>
                            <div className="mt-2 flex flex-wrap gap-1">
                              {reasons.slice(0, 2).map((r, i) => (
                                <span
                                  key={i}
                                  className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-white text-slate-600 border border-slate-200"
                                >
                                  ✓ {r}
                                </span>
                              ))}
                            </div>
                          </div>

                          {onOpenWhatsAppChat && (
                            <button
                              type="button"
                              onClick={() => {
                                const draft = buildPropertyPitchMessage(
                                  lead.name,
                                  property.title,
                                  property.locality,
                                  property.price,
                                  property.areaSqFt,
                                  property.bhk
                                );
                                onOpenWhatsAppChat(lead, draft);
                              }}
                              className="w-full py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Send className="w-3 h-3" />
                              <span>Pitch in CRM WhatsApp</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  <div className="space-y-4">
                    <form
                      onSubmit={handleScheduleVisitSubmit}
                      className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
                    >
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">
                          Property
                        </label>
                        <select
                          value={selectedPropertyId}
                          onChange={(e) => setSelectedPropertyId(e.target.value)}
                          className="w-full p-2 text-xs border border-slate-200 rounded-lg bg-white"
                        >
                          {properties.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title} ({p.locality})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">
                          Date &amp; Time
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="date"
                            value={visitDate}
                            onChange={(e) => setVisitDate(e.target.value)}
                            className="w-full p-2 text-xs border border-slate-200 rounded-lg bg-white"
                          />
                          <input
                            type="text"
                            value={visitTime}
                            onChange={(e) => setVisitTime(e.target.value)}
                            className="w-24 p-2 text-xs border border-slate-200 rounded-lg bg-white"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer"
                      >
                        + Schedule Visit
                      </button>
                    </form>

                    {(!lead.visits || lead.visits.length === 0) ? (
                      <p className="text-xs text-slate-400 italic">No site visits scheduled yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {lead.visits.map((v) => (
                          <div
                            key={v.id}
                            className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between"
                          >
                            <div>
                              <span className="font-bold text-slate-800">
                                {v.propertyTitle || 'Property Visit'}
                              </span>
                              <p className="text-slate-500 text-[11px] mt-0.5">
                                📅 {v.date} at {v.time} · Agent: {v.agent}
                              </p>
                            </div>
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase ${
                                v.status === 'completed'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-amber-100 text-amber-700'
                              }`}
                            >
                              {v.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* ═══ RIGHT COLUMN (4/12): UPDATE AFTER CONTACT + ACTIVITY (Saraswati Nagri Style) ═══ */}
            <div className="lg:col-span-4 space-y-4">
              {/* 1. UPDATE AFTER CONTACT */}
              <form
                onSubmit={handleSaveContactEntry}
                className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-3"
              >
                <div>
                  <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Update after contact
                  </h3>
                  <p className="mt-1 text-[11px] font-semibold text-slate-500">
                    Save one timeline entry and the next follow-up together.
                  </p>
                </div>

                {/* LOG AS Pill Switcher */}
                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Log as
                  </span>
                  <div className="flex min-w-0 flex-1 rounded-xl bg-slate-100 p-1">
                    {(
                      [
                        { key: 'call', label: 'Call', icon: PhoneCall },
                        { key: 'whatsapp', label: 'WhatsApp', icon: MessageSquare },
                        { key: 'note', label: 'Note', icon: FileText },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setLogType(t.key)}
                        className={`flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-black uppercase tracking-wide transition cursor-pointer ${
                          logType === t.key
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <t.icon className="h-3 w-3 shrink-0" />
                        <span>{t.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Call Outcome Picker when Call is selected */}
                {logType === 'call' && (
                  <div>
                    <label className="mb-1 block text-[10px] font-black uppercase tracking-wide text-slate-500">
                      Call Outcome
                    </label>
                    <select
                      value={callOutcome}
                      onChange={(e) => setCallOutcome(e.target.value as CallLog['outcome'])}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
                    >
                      <option value="Interested">Interested (Follow-up)</option>
                      <option value="Scheduled Visit">Site Visit Fixed</option>
                      <option value="Site Visit Done">Site Visit Done</option>
                      <option value="Follow-up Needed">Follow-up Needed</option>
                      <option value="Ringing / No Answer">Ringing / No Answer</option>
                      <option value="Price Too High">Price Too High</option>
                      <option value="Budget Mismatch">Budget Mismatch</option>
                      <option value="Already Sold">Already Sold</option>
                      <option value="Not Interested">Not Interested</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[10px] font-black uppercase tracking-wide text-slate-500">
                    Outcome note
                  </label>
                  <textarea
                    rows={2}
                    value={outcomeNote}
                    onChange={(e) => setOutcomeNote(e.target.value)}
                    placeholder={
                      logType === 'call'
                        ? 'What was discussed on the call?'
                        : logType === 'whatsapp'
                        ? 'Summary of the WhatsApp chat…'
                        : 'What should the team know?'
                    }
                    className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </div>

                <div className="flex flex-wrap items-end gap-2">
                  <label className="min-w-[165px] flex-1">
                    <span className="mb-1 block text-[10px] font-black uppercase tracking-wide text-slate-500">
                      Next follow-up
                    </span>
                    <input
                      type="datetime-local"
                      value={nextFollowUpInput}
                      onChange={(e) => setNextFollowUpInput(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-400"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={savingContactLog || !outcomeNote.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 px-3.5 py-2.5 text-xs font-black text-white transition cursor-pointer shadow-xs shrink-0"
                  >
                    {savingContactLog ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {savingContactLog
                        ? 'Saving…'
                        : `Save ${logType === 'call' ? 'call' : logType === 'whatsapp' ? 'chat' : 'note'}`}
                    </span>
                  </button>
                </div>
              </form>

              {/* 2. ACTIVITY FEED & WHATSAPP DAILY CONVERSATION CARDS */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setIsActivityOpen((prev) => !prev)}
                    className="flex flex-1 items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      Activity ({activityBundle.rows.length})
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-slate-400 transition-transform ${
                        isActivityOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={loadActivity}
                    title="Refresh activity"
                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingActivity ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {isActivityOpen &&
                  (loadingActivity ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="w-5 h-5 text-purple-500 animate-spin" />
                    </div>
                  ) : activityBundle.rows.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center">
                      <p className="text-xs font-bold text-slate-500">Nothing logged with this lead yet</p>
                      <p className="mt-0.5 text-[11px] font-medium text-slate-400">
                        Use Update after contact above or open WhatsApp to start.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-0.5">
                      {activityBundle.rows.map((entry, idx) => {
                        const newDay =
                          idx === 0 || activityBundle.rows[idx - 1].dayKey !== entry.dayKey;

                        if (entry.kind === 'conversation') {
                          return (
                            <div key={`wa-${entry.dayKey}`}>
                              {newDay && (
                                <p className="px-1 pt-2.5 pb-1 text-[10px] font-black uppercase tracking-widest text-slate-400">
                                  {entry.label}
                                </p>
                              )}
                              <button
                                type="button"
                                onClick={() => onOpenWhatsAppChat?.(lead)}
                                className="flex w-full gap-3 rounded-xl p-2.5 text-left transition hover:bg-emerald-50/60 cursor-pointer group"
                              >
                                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                                  <MessageSquare className="h-4 w-4" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-start justify-between gap-2">
                                    <p className="text-xs font-bold text-slate-800">
                                      {entry.count} {entry.count === 1 ? 'message' : 'messages'}
                                    </p>
                                    <span className="shrink-0 text-[9px] font-bold text-slate-400">
                                      {istTime(entry.firstAt)}–{istTime(entry.lastAt)}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 truncate text-xs text-slate-600">
                                    {entry.hasMedia && '📎 '}
                                    {entry.preview || 'WhatsApp message'}
                                  </p>
                                  <span className="mt-0.5 inline-block text-[10px] font-black uppercase tracking-wide text-emerald-700 group-hover:underline">
                                    {entry.inbound} in · {entry.outbound} out · open chat →
                                  </span>
                                </div>
                              </button>
                            </div>
                          );
                        }

                        const item = entry.row;
                        return (
                          <div key={item.id}>
                            {newDay && (
                              <p className="px-1 pt-2.5 pb-1 text-[10px] font-black uppercase tracking-widest text-slate-400">
                                {entry.label}
                              </p>
                            )}
                            <div className="flex gap-3 p-2.5 rounded-xl hover:bg-slate-50 transition">
                              <div
                                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                                  item.type === 'call'
                                    ? 'bg-blue-100 text-blue-600'
                                    : item.type === 'status_change'
                                    ? 'bg-amber-100 text-amber-600'
                                    : item.type === 'site_visit'
                                    ? 'bg-purple-100 text-purple-600'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {item.type === 'call' ? (
                                  <PhoneCall className="w-3.5 h-3.5" />
                                ) : item.type === 'status_change' ? (
                                  <GitCommitHorizontal className="w-3.5 h-3.5" />
                                ) : item.type === 'site_visit' ? (
                                  <Calendar className="w-3.5 h-3.5" />
                                ) : (
                                  <FileText className="w-3.5 h-3.5" />
                                )}
                              </div>

                              <div className="flex-1 min-w-0">
                                <div className="flex justify-between items-start gap-2">
                                  <p className="text-xs font-bold text-slate-800 capitalize">
                                    {item.type.replace('_', ' ')}
                                  </p>
                                  <span className="text-[9px] font-bold text-slate-400 shrink-0">
                                    {istTime(item.created_at)}
                                  </span>
                                </div>

                                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed whitespace-pre-wrap">
                                  {item.content}
                                </p>

                                {item.outcome && (
                                  <span
                                    className={`text-[10px] font-black mt-1 inline-block px-2 py-0.5 rounded uppercase tracking-wide ${
                                      item.outcome === 'Scheduled Visit' ||
                                      item.outcome === 'Site Visit Fixed' ||
                                      item.outcome === 'Site Visit Scheduled'
                                        ? 'bg-purple-50 text-purple-700'
                                        : item.outcome === 'Interested'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {item.outcome}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {activityBundle.systemCount > 0 && (
                        <div className="pt-2">
                          <button
                            type="button"
                            onClick={() => setShowSystemRows((v) => !v)}
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-[10px] font-black uppercase tracking-widest text-slate-400 transition hover:bg-slate-50 hover:text-slate-600 cursor-pointer"
                          >
                            {showSystemRows ? 'Hide' : 'Show'} system activity ({activityBundle.systemCount})
                          </button>
                          {showSystemRows && (
                            <div className="mt-2 space-y-1.5">
                              {activityBundle.systemRows.map((row) => (
                                <div key={row.id} className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                                  <p className="text-[10px] font-bold text-slate-400">
                                    {dayLabel(row.created_at)} · {istTime(row.created_at)}
                                  </p>
                                  <p className="text-[11px] font-medium text-slate-500 leading-snug">
                                    {row.content || row.type}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>

        {/* Delete Confirmation Modal */}
        {showDeleteConfirm && (
          <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
            <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-slate-200">
              <div className="flex items-center gap-3 text-rose-600 mb-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 flex items-center justify-center shrink-0 border border-rose-200">
                  <Trash2 className="w-5 h-5 text-rose-600" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 leading-tight">
                    Delete Lead Permanently
                  </h3>
                  <p className="text-xs text-rose-600 font-bold uppercase tracking-wider">
                    Super Admin Action
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-600 mb-4 leading-relaxed">
                Permanently delete <strong className="text-slate-900 font-black">{lead.name}</strong> (
                <span className="font-mono text-purple-700 font-bold">{lead.leadCode}</span>)? This
                erases the lead and interaction records from Supabase.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    onDeleteLead?.(lead.id);
                    onClose();
                  }}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/20 cursor-pointer flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Yes, Delete</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

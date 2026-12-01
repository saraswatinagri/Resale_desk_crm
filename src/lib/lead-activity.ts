/**
 * Lead timeline & WhatsApp daily conversation bucketing — adapted from
 * Saraswati Nagri CRM (_shared/interaction-buckets.ts) for Resale Desk CRM.
 * Groups noisy WhatsApp chat bursts into compact per-day cards ("X messages ·
 * X IN · Y OUT · OPEN CHAT →") while keeping calls, status changes, site
 * visits, and notes crisp and readable.
 */

export interface LeadActivityInteraction {
  id: string;
  lead_id?: string;
  type: 'call' | 'whatsapp' | 'note' | 'status_change' | 'site_visit' | string;
  direction?: 'inbound' | 'outbound' | null;
  content: string;
  outcome?: string | null;
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  visit_location?: string | null;
  wa_message_id?: string | null;
  media_type?: string | null;
  created_by?: string | null;
  actor_name?: string | null;
  created_at: string;
}

export type ActivityBucket = 'conversation' | 'import' | 'system' | 'action';

const SYSTEM_OUTCOMES = new Set([
  'speed_escalation',
  'speed_nudge',
  'lead_created',
  'duplicate_closed',
  'Reassigned',
  'Attempted',
  'followup_date_corrected',
]);

const IMPORT_PREFIX = '📋 Imported from';

const SYSTEM_PREFIXES = [
  'Imported from the Sales Team',
  'Lead created via',
  '🔗 Merge note',
  'Closed as duplicate',
];

export function bucketOfInteraction(row: LeadActivityInteraction): ActivityBucket {
  if (row.type === 'whatsapp') return 'conversation';

  const content = (row.content || '').trim();
  if (content.startsWith(IMPORT_PREFIX)) return 'import';

  if (row.outcome && SYSTEM_OUTCOMES.has(row.outcome)) return 'system';
  if (SYSTEM_PREFIXES.some((prefix) => content.startsWith(prefix))) return 'system';
  if (row.type === 'note' && !row.created_by && !row.actor_name) return 'system';

  return 'action';
}

const IST_TIMEZONE = 'Asia/Kolkata';

export function istDayKey(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-CA', { timeZone: IST_TIMEZONE });
  } catch {
    return iso.slice(0, 10);
  }
}

export function dayLabel(iso: string, now: Date = new Date()): string {
  try {
    const key = istDayKey(iso);
    if (key === istDayKey(now.toISOString())) return 'Today';
    const yesterday = new Date(now.getTime() - 86_400_000);
    if (key === istDayKey(yesterday.toISOString())) return 'Yesterday';

    const date = new Date(iso);
    const sameYear = key.slice(0, 4) === istDayKey(now.toISOString()).slice(0, 4);
    return date.toLocaleDateString('en-IN', {
      weekday: sameYear ? 'short' : undefined,
      day: 'numeric',
      month: 'short',
      year: sameYear ? undefined : 'numeric',
      timeZone: IST_TIMEZONE,
    });
  } catch {
    return 'Recent';
  }
}

export function istTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: IST_TIMEZONE,
    });
  } catch {
    return '';
  }
}

export interface ConversationDayCard {
  kind: 'conversation';
  dayKey: string;
  label: string;
  count: number;
  inbound: number;
  outbound: number;
  firstAt: string;
  lastAt: string;
  preview: string;
  hasMedia: boolean;
}

export interface ActionActivityCard {
  kind: 'action';
  dayKey: string;
  label: string;
  row: LeadActivityInteraction;
}

export type ActivityTimelineEntry = ConversationDayCard | ActionActivityCard;

export interface LeadActivityBundle {
  rows: ActivityTimelineEntry[];
  systemRows: LeadActivityInteraction[];
  systemCount: number;
  importedAt: string | null;
  totalWhatsAppMessages: number;
}

function previewOf(row: LeadActivityInteraction | undefined): string {
  return (row?.content || '').replace(/\s+/g, ' ').trim();
}

function newestFirst(a: LeadActivityInteraction, b: LeadActivityInteraction): number {
  const delta = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  return delta !== 0 ? delta : b.id.localeCompare(a.id);
}

export function buildLeadActivity(
  interactions: LeadActivityInteraction[],
  now: Date = new Date()
): LeadActivityBundle {
  const sorted = [...interactions].sort(newestFirst);

  const actions: LeadActivityInteraction[] = [];
  const systemRows: LeadActivityInteraction[] = [];
  const conversation: LeadActivityInteraction[] = [];
  let importedAt: string | null = null;

  for (const row of sorted) {
    switch (bucketOfInteraction(row)) {
      case 'conversation':
        conversation.push(row);
        break;
      case 'system':
        systemRows.push(row);
        break;
      case 'import':
        importedAt = row.created_at;
        break;
      default:
        actions.push(row);
        break;
    }
  }

  const days = new Map<string, LeadActivityInteraction[]>();
  for (const row of conversation) {
    const key = istDayKey(row.created_at);
    if (!days.has(key)) days.set(key, []);
    days.get(key)!.push(row);
  }

  const conversationRows: ConversationDayCard[] = [...days.entries()].map(([dayKey, rows]) => {
    const inbound = rows.filter(
      (r) =>
        r.direction === 'inbound' ||
        r.outcome === 'whatsapp_received' ||
        (r.content || '').trim().startsWith('[Inbound')
    ).length;

    return {
      kind: 'conversation',
      dayKey,
      label: dayLabel(rows[0].created_at, now),
      count: rows.length,
      inbound,
      outbound: Math.max(0, rows.length - inbound),
      firstAt: rows[rows.length - 1].created_at,
      lastAt: rows[0].created_at,
      preview: previewOf(rows[0]),
      hasMedia: rows.some((r) => Boolean(r.media_type)),
    };
  });

  const actionRows: ActionActivityCard[] = actions.map((row) => ({
    kind: 'action',
    dayKey: istDayKey(row.created_at),
    label: dayLabel(row.created_at, now),
    row,
  }));

  const rows: ActivityTimelineEntry[] = [...actionRows, ...conversationRows].sort((a, b) => {
    const aAt = a.kind === 'action' ? a.row.created_at : a.lastAt;
    const bAt = b.kind === 'action' ? b.row.created_at : b.lastAt;
    return new Date(bAt).getTime() - new Date(aAt).getTime();
  });

  return {
    rows,
    systemRows,
    systemCount: systemRows.length,
    importedAt,
    totalWhatsAppMessages: conversation.length,
  };
}

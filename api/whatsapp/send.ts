import { createClient } from '@supabase/supabase-js';

const supabaseUrl =
  process.env.VITE_SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  'https://bdrmbhbzlbudpfvqdjga.supabase.co';
const supabaseKey =
  process.env.VITE_SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJkcm1iaGJ6bGJ1ZHBmdnFkamdhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ4NDk5MDQsImV4cCI6MjA5MDQyNTkwNH0.o9n1G_21xuYofTY2g0HqoGWU1tUAvyJ6bLCwoJH0pOY';

const supabaseAdmin = createClient(supabaseUrl, supabaseKey);

const EVOLUTION_API_URL = (
  process.env.EVOLUTION_API_URL ||
  process.env.VITE_EVOLUTION_API_URL ||
  ''
)
  .trim()
  .replace(/\/+$/, '');
const EVOLUTION_API_KEY = (
  process.env.EVOLUTION_API_KEY ||
  process.env.VITE_EVOLUTION_API_KEY ||
  ''
).trim();

const WHATSAPP_PROVIDER = (
  process.env.WHATSAPP_PROVIDER ||
  process.env.VITE_WHATSAPP_PROVIDER ||
  'evolution'
)
  .trim()
  .toLowerCase();
const META_PHONE_NUMBER_ID = (process.env.META_PHONE_NUMBER_ID || '').trim();
const META_ACCESS_TOKEN = (process.env.META_ACCESS_TOKEN || '').trim();
const META_GRAPH_VERSION = (process.env.META_GRAPH_VERSION || 'v19.0').trim();

const RESALE_HEAD_PROFILE_ID = 'a342167a-c988-49cc-b304-29aed3fc81b4';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT_LENGTH = 4096;

function isPlaceholder(val: string): boolean {
  const v = val.toLowerCase();
  return !v || v.includes('your-evolution-host') || v.includes('your_evolution') || v.includes('changeme');
}

function isEvolutionConfigured(): boolean {
  return !isPlaceholder(EVOLUTION_API_URL) && !isPlaceholder(EVOLUTION_API_KEY);
}

function isMetaConfigured(): boolean {
  return Boolean(META_PHONE_NUMBER_ID && META_ACCESS_TOKEN);
}

function last10(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function normalizeLeadPhone(raw?: string | null): string | null {
  const phone = last10(raw);
  return phone.length === 10 ? phone : null;
}

function e164India(raw?: string | null): string {
  const phone = last10(raw);
  return phone ? `91${phone}` : '';
}

function generateWhatsAppLink(phone: string, text: string): string {
  const digits = last10(phone);
  return `https://wa.me/91${digits}?text=${encodeURIComponent(text)}`;
}

function setCorsHeaders(res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, x-api-key, Authorization'
  );
}

async function sendEvolutionText(instanceName: string, to: string, text: string) {
  try {
    const evoRes = await fetch(`${EVOLUTION_API_URL}/message/sendText/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: EVOLUTION_API_KEY,
      },
      body: JSON.stringify({
        number: to,
        text: text.trim(),
      }),
    });
    const evoData = await evoRes.json().catch(() => null);
    if (!evoRes.ok) {
      return { ok: false as const, error: evoData?.message || evoData?.error || `Evolution HTTP ${evoRes.status}` };
    }
    return {
      ok: true as const,
      messageId: evoData?.key?.id || evoData?.message?.key?.id || evoData?.id || null,
    };
  } catch (err: any) {
    return { ok: false as const, error: err?.message || 'Network error reaching Evolution API' };
  }
}

async function sendMetaText(to: string, text: string) {
  try {
    const recipient = e164India(to);
    const metaRes = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${META_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${META_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: recipient,
        type: 'text',
        text: { body: text.trim() },
      }),
    });
    const metaData = await metaRes.json().catch(() => null);
    if (!metaRes.ok) {
      return { ok: false as const, error: metaData?.error?.message || `Meta HTTP ${metaRes.status}` };
    }
    return {
      ok: true as const,
      messageId: metaData?.messages?.[0]?.id || null,
    };
  } catch (err: any) {
    return { ok: false as const, error: err?.message || 'Network error reaching Meta WhatsApp API' };
  }
}

async function archiveOutbound(params: {
  provider: string;
  instanceName: string;
  messageId: string;
  to: string;
  text: string;
  waFrom: string | null;
  leadId?: string | null;
}) {
  try {
    const { data: existing } = await supabaseAdmin
      .from('whatsapp_messages')
      .select('id')
      .eq('provider', params.provider)
      .eq('wa_message_id', params.messageId)
      .maybeSingle();
    if (existing) return;

    const recipient = e164India(params.to);
    await supabaseAdmin.from('whatsapp_messages').insert({
      provider: params.provider,
      instance_name: params.instanceName,
      chat_jid: `${recipient}@s.whatsapp.net`,
      wa_message_id: params.messageId,
      direction: 'outbound',
      from_number: params.waFrom,
      to_number: recipient,
      text: params.text,
      is_group: false,
      message_timestamp: new Date().toISOString(),
      lead_id: params.leadId || null,
    });
  } catch (err) {
    console.warn('[WhatsApp Archive Outbound] Warning:', err);
  }
}

export default async function handler(req: any, res: any) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const { leadId, phone, text, senderAgentId, instanceName: requestedInstance } = req.body || {};
    const trimmed = String(text || '').trim();

    if (!trimmed) {
      return res.status(400).json({ ok: false, error: 'Message text is required.' });
    }
    if (trimmed.length > MAX_TEXT_LENGTH) {
      return res.status(400).json({ ok: false, error: `Message exceeds ${MAX_TEXT_LENGTH} characters.` });
    }

    let lead: { id: string; phone: string | null; whatsapp: string | null; assigned_to: string | null } | null = null;
    if (leadId && UUID_RE.test(String(leadId))) {
      const { data } = await supabaseAdmin
        .from('leads')
        .select('id, phone, whatsapp, assigned_to')
        .eq('id', leadId)
        .maybeSingle();
      lead = data;
      if (!lead) {
        return res.status(404).json({ ok: false, error: 'Lead not found.' });
      }
    }

    const toPhone = normalizeLeadPhone(lead?.whatsapp || lead?.phone || phone);
    if (!toPhone) {
      return res.status(400).json({ ok: false, error: 'This lead has no phone number on file.' });
    }

    const fallbackWaLink = generateWhatsAppLink(toPhone, trimmed);
    const ownerId =
      (lead?.assigned_to && UUID_RE.test(lead.assigned_to) ? lead.assigned_to : null) ||
      (senderAgentId && UUID_RE.test(String(senderAgentId)) ? String(senderAgentId) : null) ||
      RESALE_HEAD_PROFILE_ID;

    let delivered = false;
    let deliveryError: string | null = null;
    let configured = false;
    let messageId = `RD_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    let instanceName = String(requestedInstance || `agent_${ownerId}`);
    let waFrom: string | null = null;
    let providerName = WHATSAPP_PROVIDER || 'evolution';

    if (WHATSAPP_PROVIDER === 'meta' && isMetaConfigured()) {
      configured = true;
      providerName = 'meta';
      const metaRes = await sendMetaText(toPhone, trimmed);
      if (metaRes.ok) {
        delivered = true;
        if (metaRes.messageId) messageId = metaRes.messageId;
      } else {
        deliveryError = metaRes.error;
      }
    } else if (isEvolutionConfigured()) {
      configured = true;
      providerName = 'evolution';
      let { data: session } = await supabaseAdmin
        .from('whatsapp_sessions')
        .select('instance_name, status, phone_number, agent_id')
        .eq('agent_id', ownerId)
        .maybeSingle();

      if (!session || session.status !== 'connected') {
        const { data: anyConnected } = await supabaseAdmin
          .from('whatsapp_sessions')
          .select('instance_name, status, phone_number, agent_id')
          .eq('status', 'connected')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (anyConnected) {
          session = anyConnected;
        }
      }

      if (session && session.status === 'connected') {
        instanceName = session.instance_name || instanceName;
        waFrom = session.phone_number || null;
        const recipient = e164India(toPhone);
        const evoRes = await sendEvolutionText(instanceName, recipient, trimmed);
        if (evoRes.ok) {
          delivered = true;
          if (evoRes.messageId) messageId = evoRes.messageId;
        } else {
          deliveryError = evoRes.error;
        }
      } else {
        deliveryError = 'No connected WhatsApp session in Supabase. Scan QR inside CRM WhatsApp Gateway.';
      }
    } else {
      deliveryError =
        WHATSAPP_PROVIDER === 'meta'
          ? 'Missing META_PHONE_NUMBER_ID or META_ACCESS_TOKEN in server environment variables.'
          : 'Missing EVOLUTION_API_URL or EVOLUTION_API_KEY in server environment variables.';
    }

    const now = new Date().toISOString();
    await archiveOutbound({
      provider: providerName,
      instanceName,
      messageId,
      to: toPhone,
      text: trimmed,
      waFrom,
      leadId: lead?.id,
    });

    if (lead?.id) {
      await supabaseAdmin.from('lead_interactions').insert({
        lead_id: lead.id,
        type: 'whatsapp',
        content: trimmed,
        direction: 'outbound',
        wa_message_id: messageId,
        wa_from: waFrom,
        outcome: delivered ? 'whatsapp_delivered' : 'whatsapp_sent',
        created_by: ownerId,
        created_at: now,
        delivery_status: delivered ? 'delivered' : 'sent',
      });

      await supabaseAdmin
        .from('leads')
        .update({
          last_contacted_at: now,
          last_contact: now,
          updated_at: now,
        })
        .eq('id', lead.id);
    }

    return res.status(200).json({
      ok: true,
      delivered,
      configured,
      needsConfig: !configured,
      error: deliveryError || undefined,
      messageId,
      instanceName,
      from: waFrom ? last10(waFrom) : null,
      waLink: fallbackWaLink,
    });
  } catch (error: any) {
    console.error('API /api/whatsapp/send error:', error);
    return res.status(500).json({ ok: false, error: error?.message || 'Internal server error' });
  }
}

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

const supabase = createClient(supabaseUrl, supabaseKey);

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

function isPlaceholder(val: string): boolean {
  const v = val.toLowerCase();
  return !v || v.includes('your-evolution-host') || v.includes('your_evolution') || v.includes('changeme');
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { agentId, instanceName } = (req.method === 'POST' ? req.body : req.query) || {};
  const effectiveInstance = instanceName || (agentId ? `agent_${agentId}` : 'agent_dbc71212-d38b-40cc-8df2-4a99828ff449');

  try {
    if (WHATSAPP_PROVIDER === 'meta') {
      const configured = Boolean(META_PHONE_NUMBER_ID && META_ACCESS_TOKEN);
      return res.status(200).json({
        ok: true,
        unsupported: true,
        configured,
        status: configured ? 'connected' : 'disconnected',
        missingKeys: configured ? [] : ['META_PHONE_NUMBER_ID', 'META_ACCESS_TOKEN'],
        message: configured
          ? 'Meta WhatsApp Cloud API uses one company number. No QR scan is needed.'
          : 'Meta WhatsApp API keys (META_PHONE_NUMBER_ID, META_ACCESS_TOKEN) are not configured in Vercel environment variables.',
      });
    }

    if (isPlaceholder(EVOLUTION_API_URL) || isPlaceholder(EVOLUTION_API_KEY)) {
      const missingKeys: string[] = [];
      if (isPlaceholder(EVOLUTION_API_URL)) missingKeys.push('EVOLUTION_API_URL');
      if (isPlaceholder(EVOLUTION_API_KEY)) missingKeys.push('EVOLUTION_API_KEY');

      const { data: session } = await supabase
        .from('whatsapp_sessions')
        .select('*')
        .eq('instance_name', effectiveInstance)
        .maybeSingle();

      return res.status(200).json({
        ok: true,
        configured: false,
        missingKeys,
        message: `Evolution API keys not configured (${missingKeys.join(', ')}). Add your Evolution API host URL & global apikey in Vercel Environment Variables to generate QR codes and send messages.`,
        session: session || null,
      });
    }

    let evoRes = await fetch(`${EVOLUTION_API_URL}/instance/connect/${encodeURIComponent(effectiveInstance)}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        apikey: EVOLUTION_API_KEY,
      },
    });

    let evoData = await evoRes.json().catch(() => null);

    if (!evoRes.ok || evoData?.error || evoData?.status === 404) {
      const webhookUrl =
        process.env.VITE_APP_URL ||
        process.env.NEXT_PUBLIC_APP_URL ||
        'https://resaledeskcrm.vercel.app';
      const createRes = await fetch(`${EVOLUTION_API_URL}/instance/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: EVOLUTION_API_KEY,
        },
        body: JSON.stringify({
          instanceName: effectiveInstance,
          integration: 'WHATSAPP-BAILEYS',
          qrcode: true,
          webhook: `${webhookUrl.replace(/\/+$/, '')}/api/whatsapp/webhook`,
          webhook_by_events: false,
          events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE', 'QRCODE_UPDATED'],
        }),
      });

      const createData = await createRes.json().catch(() => null);
      if (createData?.qrcode?.base64 || createData?.base64 || createData?.code) {
        evoData = createData;
      } else {
        evoRes = await fetch(`${EVOLUTION_API_URL}/instance/connect/${encodeURIComponent(effectiveInstance)}`, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            apikey: EVOLUTION_API_KEY,
          },
        });
        evoData = await evoRes.json().catch(() => null);
      }
    }

    const qr = evoData?.base64 || evoData?.qrcode?.base64 || evoData?.code || null;
    const pairingCode = evoData?.pairingCode || null;
    const rawState = String(evoData?.state || evoData?.instance?.state || '').toLowerCase();
    const state = rawState || (qr ? 'connecting' : 'connected');

    const now = new Date().toISOString();
    try {
      await supabase
        .from('whatsapp_sessions')
        .upsert(
          {
            agent_id: agentId || 'dbc71212-d38b-40cc-8df2-4a99828ff449',
            instance_name: effectiveInstance,
            provider: 'evolution',
            status: state === 'open' ? 'connected' : state === 'connecting' ? 'connecting' : 'disconnected',
            last_seen_at: now,
            updated_at: now,
          },
          { onConflict: 'agent_id' }
        );
    } catch {
      // Best-effort session sync
    }

    return res.status(200).json({
      ok: true,
      configured: true,
      instanceName: effectiveInstance,
      qrCode: qr,
      pairingCode,
      state,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to connect instance' });
  }
}

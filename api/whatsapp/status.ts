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

const RESALE_HEAD_PROFILE_ID = 'a342167a-c988-49cc-b304-29aed3fc81b4';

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

function setCorsHeaders(res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, x-api-key, Authorization'
  );
}

export default async function handler(req: any, res: any) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const agentId = String(req.query?.agentId || RESALE_HEAD_PROFILE_ID);
  const evolutionReady = isEvolutionConfigured();
  const metaReady = isMetaConfigured();
  const configured = WHATSAPP_PROVIDER === 'meta' ? metaReady : evolutionReady;

  const missingKeys: string[] = [];
  if (WHATSAPP_PROVIDER === 'meta') {
    if (!META_PHONE_NUMBER_ID) missingKeys.push('META_PHONE_NUMBER_ID');
    if (!META_ACCESS_TOKEN) missingKeys.push('META_ACCESS_TOKEN');
  } else {
    if (isPlaceholder(EVOLUTION_API_URL)) missingKeys.push('EVOLUTION_API_URL');
    if (isPlaceholder(EVOLUTION_API_KEY)) missingKeys.push('EVOLUTION_API_KEY');
  }

  const { data: allSessions } = await supabaseAdmin
    .from('whatsapp_sessions')
    .select('agent_id, instance_name, status, phone_number, last_connected_at, last_seen_at')
    .order('updated_at', { ascending: false });

  const sessions = allSessions || [];
  const connectedCount = sessions.filter((s: any) => s.status === 'connected').length;
  const session =
    sessions.find((s: any) => s.agent_id === agentId) ||
    sessions.find((s: any) => s.status === 'connected') ||
    null;

  if (WHATSAPP_PROVIDER === 'meta' && metaReady) {
    return res.status(200).json({
      configured: true,
      connected: true,
      status: 'connected',
      provider: 'meta',
      supportsPerAgentInstances: false,
      connectedCount,
      missingKeys: [],
      agentId,
    });
  }

  if (!session) {
    return res.status(200).json({
      configured,
      connected: false,
      status: 'disconnected',
      provider: 'evolution',
      supportsPerAgentInstances: true,
      connectedCount,
      missingKeys,
      agentId,
    });
  }

  let status = session.status || 'disconnected';
  let phoneNumber = session.phone_number || null;
  let stale = false;
  let gatewayReachable = false;

  if (evolutionReady && session.instance_name) {
    try {
      const evoRes = await fetch(
        `${EVOLUTION_API_URL}/instance/connectionState/${encodeURIComponent(session.instance_name)}`,
        {
          method: 'GET',
          headers: { apikey: EVOLUTION_API_KEY },
        }
      );
      if (evoRes.ok) gatewayReachable = true;
      const live = await evoRes.json().catch(() => null);
      const state = String(live?.state || live?.instance?.state || '').toLowerCase();
      if (state === 'open') status = 'connected';
      else if (state === 'connecting' || state === 'qr') status = 'connecting';
      else if (state) status = 'disconnected';
      if (live?.instance?.owner || live?.owner) {
        phoneNumber = String(live.instance?.owner || live.owner);
      }
    } catch {
      stale = true;
    }
  }

  if (evolutionReady && !stale && session.agent_id) {
    const now = new Date().toISOString();
    await supabaseAdmin
      .from('whatsapp_sessions')
      .update({
        status,
        last_seen_at: now,
        updated_at: now,
        ...(phoneNumber ? { phone_number: phoneNumber } : {}),
        ...(status === 'connected' && session.status !== 'connected' ? { last_connected_at: now } : {}),
      })
      .eq('agent_id', session.agent_id);
  }

  return res.status(200).json({
    configured,
    gatewayReachable,
    connected: status === 'connected',
    status,
    phoneNumber,
    instanceName: session.instance_name,
    provider: WHATSAPP_PROVIDER || 'evolution',
    supportsPerAgentInstances: WHATSAPP_PROVIDER !== 'meta',
    connectedCount,
    missingKeys,
    agentId,
    stale,
  });
}

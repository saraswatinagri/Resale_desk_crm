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
const META_WEBHOOK_VERIFY_TOKEN = (process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim();
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();

function isPlaceholder(val: string): boolean {
  const v = val.toLowerCase();
  return !v || v.includes('your-evolution-host') || v.includes('your_evolution') || v.includes('your_gemini');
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

function unwrapMessage(msg: any): { text: string; mediaType?: string; mediaUrl?: string } {
  if (!msg) return { text: '' };
  const inner =
    msg.ephemeralMessage?.message ||
    msg.viewOnceMessage?.message ||
    msg.viewOnceMessageV2?.message ||
    msg.documentWithCaptionMessage?.message ||
    msg;

  const text =
    inner.conversation ||
    inner.extendedTextMessage?.text ||
    inner.imageMessage?.caption ||
    inner.videoMessage?.caption ||
    inner.documentMessage?.caption ||
    '';

  let mediaType: string | undefined;
  let mediaUrl: string | undefined;
  if (inner.imageMessage) {
    mediaType = 'image';
    mediaUrl = inner.imageMessage.url || inner.mediaUrl;
  } else if (inner.videoMessage) {
    mediaType = 'video';
    mediaUrl = inner.videoMessage.url || inner.mediaUrl;
  } else if (inner.documentMessage) {
    mediaType = 'document';
    mediaUrl = inner.documentMessage.url || inner.mediaUrl;
  } else if (inner.audioMessage) {
    mediaType = 'audio';
    mediaUrl = inner.audioMessage.url || inner.mediaUrl;
  }
  return { text: String(text || '').trim(), mediaType, mediaUrl };
}

async function sendWhatsAppReply(instanceName: string, recipientNumber: string, text: string) {
  if (isPlaceholder(EVOLUTION_API_URL) || isPlaceholder(EVOLUTION_API_KEY) || !recipientNumber || !text) {
    return null;
  }
  try {
    const evoRes = await fetch(`${EVOLUTION_API_URL}/message/sendText/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: EVOLUTION_API_KEY,
      },
      body: JSON.stringify({
        number: recipientNumber,
        text: text.trim(),
      }),
    });
    if (evoRes.ok) {
      const evoData = await evoRes.json().catch(() => null);
      return evoData?.key?.id || evoData?.message?.key?.id || evoData?.id || 'SENT';
    }
  } catch (err) {
    console.warn('Webhook reply warning:', err);
  }
  return null;
}

async function generateAutoReply(message: string, senderName: string) {
  if (!isPlaceholder(GEMINI_API_KEY) && GEMINI_API_KEY) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: {
              parts: [
                {
                  text: 'You are Riya, friendly AI real estate assistant for Saraswati Nagri & Nagpur Properties Resale Desk. Reply in short Hinglish (2-3 sentences).',
                },
              ],
            },
            contents: [{ role: 'user', parts: [{ text: `Client ${senderName}: "${message}"` }] }],
            generationConfig: { temperature: 0.7, maxOutputTokens: 200 },
          }),
        }
      );
      if (res.ok) {
        const json: any = await res.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return { replyText: text, source: 'gemini_api', modelUsed: 'gemini-2.5-flash' };
      }
    } catch {
      // Fallback below
    }
  }
  return {
    replyText: `Namaste ${senderName || 'ji'}! 🙏 Saraswati Nagri & Nagpur Properties Resale Desk mein swagat hai. Besa, Lonara & Wardha Road par verified plots, flats aur commercial shops available hain. Aapka preferred area aur budget share karein! 📞 +91 89560 40220`,
    source: 'fallback_template',
    modelUsed: 'smart_nagpur_template',
  };
}

export default async function handler(req: any, res: any) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method === 'GET') {
    // Meta Cloud API verification handshake
    if (req.query?.['hub.mode'] === 'subscribe' && req.query?.['hub.challenge']) {
      if (META_WEBHOOK_VERIFY_TOKEN && req.query?.['hub.verify_token'] !== META_WEBHOOK_VERIFY_TOKEN) {
        return res.status(403).send('Forbidden');
      }
      return res.status(200).send(String(req.query['hub.challenge']));
    }

    const testMsg = req.query?.message || req.query?.text;
    if (testMsg) {
      const aiReply = await generateAutoReply(String(testMsg), String(req.query?.name || 'Test Client'));
      return res.status(200).json({
        ok: true,
        mode: 'webhook_test_reply',
        input: testMsg,
        reply: aiReply.replyText,
        source: aiReply.source,
        modelUsed: aiReply.modelUsed,
        timestamp: new Date().toISOString(),
      });
    }

    const evolutionConfigured = !isPlaceholder(EVOLUTION_API_URL) && !isPlaceholder(EVOLUTION_API_KEY);
    return res.status(200).json({
      status: 'active',
      service: 'Nagpur Properties & Saraswati Nagri Resale WhatsApp Webhook',
      provider: WHATSAPP_PROVIDER || 'evolution',
      evolutionConfigured,
      geminiConfigured: !isPlaceholder(GEMINI_API_KEY) && Boolean(GEMINI_API_KEY),
      connectedAt: new Date().toISOString(),
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = req.body || {};
    const eventType = String(body.event || body.type || '').toLowerCase().replace(/_/g, '.');
    const instanceName = body.instance || body.instanceName || 'agent_dbc71212-d38b-40cc-8df2-4a99828ff449';
    const now = new Date().toISOString();

    if (eventType === 'connection.update' || eventType === 'connection_update') {
      const state = body.data?.state || body.state;
      const status =
        state === 'open' ? 'connected' : state === 'connecting' || state === 'qr' ? 'connecting' : 'disconnected';

      await supabase
        .from('whatsapp_sessions')
        .update({
          status,
          updated_at: now,
          last_seen_at: now,
          ...(status === 'connected' ? { last_connected_at: now } : {}),
        })
        .eq('instance_name', instanceName);

      return res.status(200).json({ ok: true, handled: 'connection.update', status });
    }

    if (eventType === 'messages.upsert' || eventType === 'messages_upsert') {
      const rawData = body.data;
      const items: any[] = Array.isArray(rawData)
        ? rawData
        : Array.isArray(rawData?.messages)
        ? rawData.messages
        : rawData
        ? [rawData]
        : [];

      let processedCount = 0;

      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const key = item.key || item.message?.key || {};
        const fromMe = Boolean(key.fromMe);
        const remoteJid = String(key.remoteJid || item.from || '');
        if (!remoteJid || remoteJid.includes('@broadcast') || fromMe) continue;

        const isGroup = remoteJid.endsWith('@g.us');
        const digits = remoteJid.replace(/\D/g, '');
        const phone10 = digits.slice(-10);
        if (phone10.length < 10) continue;

        const { text, mediaType, mediaUrl } = unwrapMessage(item.message || item);
        const pushName = item.pushName || item.verifiedName || '';
        const lower = text.toLowerCase();

        if (
          isGroup &&
          !['resale', 'plot', 'flat', 'shop', 'dukan', 'bhk', 'time of visit'].some((k) => lower.includes(k))
        ) {
          continue;
        }

        const messageId = key.id || `IN_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

        let { data: lead } = await supabase
          .from('leads')
          .select('id, name, status, assigned_to, interaction_count')
          .or(`phone.ilike.%${phone10}%,whatsapp.ilike.%${phone10}%`)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!lead) {
          const { data: createdLead } = await supabase
            .from('leads')
            .insert({
              name: pushName.trim() || `WhatsApp ${phone10}`,
              phone: phone10,
              whatsapp: phone10,
              entity: 'Saraswati Nagri',
              source: 'WhatsApp',
              status: 'New Inquiry',
              assigned_to: 'a342167a-c988-49cc-b304-29aed3fc81b4',
              created_at: now,
              updated_at: now,
            })
            .select('id, name, status, assigned_to, interaction_count')
            .maybeSingle();
          lead = createdLead;
        }

        await supabase.from('whatsapp_messages').insert({
          provider: 'evolution',
          instance_name: instanceName,
          chat_jid: remoteJid,
          wa_message_id: messageId,
          direction: 'inbound',
          from_number: digits,
          to_number: '918956040220',
          text: text || (mediaType ? `[Attachment: ${mediaType}]` : '[Message]'),
          media_url: mediaUrl || null,
          media_type: mediaType || null,
          push_name: pushName || null,
          is_group: isGroup,
          message_timestamp: now,
          lead_id: lead?.id || null,
          created_at: now,
        });

        if (lead?.id) {
          await supabase.from('lead_interactions').insert({
            lead_id: lead.id,
            type: 'whatsapp',
            content: text,
            direction: 'inbound',
            wa_message_id: messageId,
            outcome: 'whatsapp_received',
            created_at: now,
          });

          await supabase
            .from('leads')
            .update({
              last_contacted_at: now,
              interaction_count: Number(lead.interaction_count || 0) + 1,
              updated_at: now,
            })
            .eq('id', lead.id);
        }

        if (!isGroup && text.trim().length > 1) {
          const aiReply = await generateAutoReply(text, pushName || lead?.name || 'ji');
          if (aiReply?.replyText) {
            await sendWhatsAppReply(instanceName, `91${phone10}`, aiReply.replyText);
          }
        }

        processedCount++;
      }

      await supabase
        .from('whatsapp_sessions')
        .update({ last_seen_at: now, status: 'connected', updated_at: now })
        .eq('instance_name', instanceName);

      return res.status(200).json({ ok: true, handled: 'messages.upsert', processedCount });
    }

    return res.status(200).json({ ok: true, ignored: eventType });
  } catch (err: any) {
    console.error('Webhook processing exception:', err);
    return res.status(200).json({ ok: false, error: err.message || 'Webhook exception' });
  }
}

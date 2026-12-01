function setCorsHeaders(res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  );
}

async function generateReplyServerSide(params: {
  message: string;
  senderName: string;
  locality: string;
  budget: string;
  apiKey: string;
}) {
  const { message, senderName, locality, budget, apiKey } = params;

  if (apiKey && !apiKey.includes('your_gemini')) {
    const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    for (const model of models) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: {
                parts: [
                  {
                    text: 'You are Riya, warm real estate sales concierge for Saraswati Nagri & Nagpur Properties Resale Desk. Reply in natural Hinglish (2-4 concise sentences). Mention verified NMRDA/RL plots in Lonara/Besa, flats, villas, or commercial shops in Nagpur, free Sunday site visit with car pickup, and ask a helpful follow-up question.',
                  },
                ],
              },
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `Client: ${senderName}, Preferred Locality: ${locality}, Budget: ${budget}\nMessage: "${message}"`,
                    },
                  ],
                },
              ],
              generationConfig: { temperature: 0.7, maxOutputTokens: 250 },
            }),
          }
        );
        if (res.ok) {
          const json: any = await res.json();
          const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (text) {
            return { replyText: text, source: 'gemini_api', modelUsed: model };
          }
        }
      } catch {
        // Fallback to next model
      }
    }
  }

  return {
    replyText: `Namaste ${senderName} ji! 🙏 Saraswati Nagri & Nagpur Properties Resale Desk mein aapka swagat hai. ${locality} mein verified NMRDA/RL plots, 2/3 BHK flats aur commercial shops ${budget} range mein available hain. Kya main aapko matching options WhatsApp karoon aur Sunday site visit schedule karein? 📞 +91 89560 40220`,
    source: 'fallback_template',
    modelUsed: 'smart_nagpur_template',
  };
}

export default async function handler(req: any, res: any) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const queryMessage = req.query?.message || req.query?.text || req.query?.q;
  const bodyMessage = req.body?.message || req.body?.text;
  const message = String(
    queryMessage || bodyMessage || 'Namaste, Saraswati Nagri 11 Lonara me plot rate kya hai?'
  ).trim();

  const envKey = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();
  const apiKey = String(req.query?.key || req.body?.key || envKey || '').trim();
  const name = String(req.query?.name || req.body?.name || 'Kapil Gahukar').trim();
  const locality = String(req.query?.locality || req.body?.locality || 'Wardha Road, Nagpur').trim();
  const budget = String(req.query?.budget || req.body?.budget || '₹25L - ₹50L').trim();

  try {
    const aiResponse = await generateReplyServerSide({
      message,
      senderName: name,
      locality,
      budget,
      apiKey,
    });

    return res.status(200).json({
      ok: true,
      service: 'Saraswati Nagri & Resale Desk WhatsApp Backend Auto-Reply',
      hasApiKeyConfigured: Boolean(apiKey && !apiKey.includes('your_gemini')),
      leadProfileUsed: { name, locality, budget },
      incomingClientMessage: message,
      autoReplySentToClient: aiResponse.replyText,
      engine: aiResponse.source,
      model: aiResponse.modelUsed,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    return res.status(500).json({
      ok: false,
      error: 'Backend auto-reply processing exception',
      details: err.message,
    });
  }
}

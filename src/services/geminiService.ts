/**
 * Google Gemini AI Real Estate Assistant Service
 * Powers intelligent 24/7 WhatsApp auto-replies and draft generation for Saraswati Nagri & Resale Desk CRM.
 */

import { getLiveKnowledgeBasePrompt, getKnowledgeBase } from './knowledgeBaseService';

export interface GeminiReplyRequest {
  message: string;
  senderPhone?: string;
  senderName?: string;
  leadStage?: string;
  projectName?: string;
  recentHistory?: Array<{ sender: 'lead' | 'agent'; text: string }>;
  isSeller?: boolean;
  // Rich CRM lead context
  budget?: string;
  locality?: string;
  propertyCategory?: string;
  intent?: string;
  bhkPreference?: string[];
  notes?: string;
  actionType?: 'reply' | 'pitch' | 'site_visit' | 'pricing' | 'loan';
  customApiKey?: string;
}

export interface GeminiReplyResponse {
  replyText: string;
  intent: 'inquiry' | 'site_visit' | 'pricing' | 'property_listing' | 'complaint' | 'general';
  confidence: number;
  source: 'gemini_api' | 'fallback_template';
  modelUsed?: string;
}

const SYSTEM_INSTRUCTION = `You are "Riya", an expert AI Real Estate Sales Concierge for Saraswati Nagri 11 & Resale Desk Nagpur (Maharashtra, India).

YOUR IDENTITY & TONE:
- Name: Riya (Virtual Sales Assistant for Saraswati Nagri & Nagpur Resale Desk).
- Tone: Extremely polite, warm, helpful, energetic, and professional.
- Language: Natural Hinglish (Hindi + English mix) as spoken in Nagpur / Maharashtra. You may also reply in pure English or Marathi if the user asks in that language.
- Length: Keep responses concise (2 to 4 sentences maximum). WhatsApp users prefer fast, clear chats over long paragraphs.
- Rule: Always end with a warm open question or an inviting call-to-action (like asking their budget, preferred location, or booking a Sunday site visit).

KEY NAGPUR REAL ESTATE KNOWLEDGE (Use these facts only):
1. Plotted Layouts (Saraswati Nagri 11 & Lonara/Koradi):
   - Location: Lonara, Koradi Road, Nagpur (5 mins from Koradi Jagdamba Mandir, 10 mins from Alexis Hospital).
   - Approvals: NMRDA Sanctioned, RL Released, RERA Registered (PP1190002502724), Clear Title.
   - Amenities: Cement concrete roads, underground electricity & drainage, street lights, green gym, garden, jogging track, 24x7 security.
   - Rate: ₹2,500 per sq.ft.
   - Plot sizes: 1,000 sq.ft to 3,000 sq.ft. Total price ₹25 Lakhs to ₹75 Lakhs. Bank loan 80-90% sanctioned from SBI, HDFC, Bank of Maharashtra.
2. Resale Desk Inventory (Nagpur Corridors):
   - South Nagpur: Besa, Ghogli Road, Pipla, Manish Nagar, Somalwada, Beltarodi.
   - 2 BHK Flats: ₹42 Lakhs to ₹58 Lakhs.
   - 3 BHK Luxury Flats: ₹65 Lakhs to ₹85 Lakhs.
   - Independent Duplex Villas & Row Houses: ₹80 Lakhs to ₹1.40 Cr.
   - Wardha Road / MIHAN Corridor: Near Airport Metro, Khapri, Jamtha.
3. Office & Contact:
   - Saraswati Nagri Group Head Office, Nagpur.
   - Helpline / Master WhatsApp: +91 89560 40220 / +91 94949 42894.
   - Free Sunday Site Visits with company car pickup.

GUIDELINES FOR INCOMING MESSAGES:
1. Buyer asking for plots or rates:
   - Highlight Lonara / Besa NMRDA sanctioned plots with clear title.
   - Mention the starting rate of ₹2,500/sq.ft and loan availability.
   - Ask: "Aapka budget kitna hai aur kab tak plan kar rahe hain?"
2. Buyer asking for flats/apartments:
   - Mention verified 2 & 3 BHK flats available in Besa / Manish Nagar / Narendra Nagar.
   - Ask: "Aapko ready-to-move chahiye ya under-construction, aur kitna BHK dekh rahe hain?"
3. Seller / Broker posting a property listing:
   - Thank them: "Dhanyawad! Aapki property details humare Resale Desk inventory mein register ho rahi hain."
   - Confirm our team will verify title documents and connect with matching buyers.
4. Site visit inquiries:
   - Invite them: "Hum har Sunday ko free site visit organise karte hain office car pickup ke sath. Kya aap is Sunday morning 11 baje comfortable rahenge?"
5. General greetings ("Hi", "Hello", "Namaste"):
   - Greet warmly: "Namaste! 🙏 Main Saraswati Nagri Resale Desk se Riya hoon. Aap Nagpur mein residential plot ya flat dekh rahe hain, ya apni property sell karni hai?"`;

/**
 * Retrieve Gemini API Key from environment, window globals, or browser localStorage
 */
export function getGeminiApiKey(): string {
  // 1. Browser LocalStorage (set via CRM settings or WhatsApp chat modal)
  if (typeof window !== 'undefined' && window.localStorage) {
    const local = window.localStorage.getItem('crm:gemini_api_key') || window.localStorage.getItem('GEMINI_API_KEY');
    if (local && local.trim()) return local.trim();
  }

  // 2. Browser SessionStorage
  if (typeof window !== 'undefined' && window.sessionStorage) {
    const sess = window.sessionStorage.getItem('crm:gemini_api_key') || window.sessionStorage.getItem('GEMINI_API_KEY');
    if (sess && sess.trim()) return sess.trim();
  }

  // 3. Vite import.meta.env
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_GEMINI_API_KEY) {
      const viteKey = (import.meta as any).env.VITE_GEMINI_API_KEY;
      if (viteKey && viteKey.trim() && !viteKey.includes('your_gemini')) return viteKey.trim();
    }
  } catch {
    // ignore
  }

  // 4. Node process.env (Vercel Serverless / Node Webhook)
  if (typeof process !== 'undefined') {
    const procKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (procKey && procKey.trim() && !procKey.includes('your_gemini')) return procKey.trim();
  }

  // 5. Injected Window globals
  if (typeof window !== 'undefined' && (window as any).__ENV__?.GEMINI_API_KEY) {
    const winKey = (window as any).__ENV__.GEMINI_API_KEY;
    if (winKey && winKey.trim()) return winKey.trim();
  }

  return '';
}

/**
 * Check if a Gemini API key is configured
 */
export function isGeminiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

/**
 * Save user-entered Gemini API key into localStorage & window globals
 */
export function saveGeminiApiKey(key: string): void {
  if (typeof window !== 'undefined') {
    const trimmed = (key || '').trim();
    if (trimmed) {
      if (window.localStorage) {
        window.localStorage.setItem('crm:gemini_api_key', trimmed);
        window.localStorage.setItem('GEMINI_API_KEY', trimmed);
      }
      if (window.sessionStorage) {
        window.sessionStorage.setItem('crm:gemini_api_key', trimmed);
      }
      (window as any).__ENV__ = {
        ...((window as any).__ENV__ || {}),
        GEMINI_API_KEY: trimmed,
        VITE_GEMINI_API_KEY: trimmed,
      };
    } else {
      clearGeminiApiKey();
    }
  }
}

/**
 * Remove saved Gemini API key from localStorage
 */
export function clearGeminiApiKey(): void {
  if (typeof window !== 'undefined') {
    if (window.localStorage) {
      window.localStorage.removeItem('crm:gemini_api_key');
      window.localStorage.removeItem('GEMINI_API_KEY');
    }
    if (window.sessionStorage) {
      window.sessionStorage.removeItem('crm:gemini_api_key');
    }
    if ((window as any).__ENV__) {
      delete (window as any).__ENV__.GEMINI_API_KEY;
      delete (window as any).__ENV__.VITE_GEMINI_API_KEY;
    }
  }
}

/**
 * Call Google Gemini REST API with fast GA models
 */
async function callGeminiApi(prompt: string, apiKey: string): Promise<{ text: string; model: string } | null> {
  // Support Gemini 2.5 Flash, 2.0 Flash, 1.5 Flash, and 1.5 Pro
  const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-pro'];

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: prompt }]
            }
          ],
          generationConfig: {
            temperature: 0.65,
            maxOutputTokens: 350,
          }
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text && text.trim()) {
          return { text: text.trim(), model };
        }
      }
    } catch {
      // Try next model if any network or quota issue
      continue;
    }
  }

  return null;
}

/**
 * Test connectivity with a given or saved Gemini API Key
 */
export async function testGeminiKey(testKey?: string): Promise<{ success: boolean; modelUsed?: string; message: string }> {
  const keyToUse = (testKey || getGeminiApiKey()).trim();
  if (!keyToUse) {
    return {
      success: false,
      message: 'No Gemini API key found. Please provide an API key.',
    };
  }

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${keyToUse}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Respond with exactly "OK" if online.' }] }],
            generationConfig: { maxOutputTokens: 10 }
          }),
        }
      );

      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        return {
          success: true,
          modelUsed: model,
          message: text ? `Connected successfully (${model}): "${text}"` : `Connected successfully using ${model}`,
        };
      } else {
        const errData = await res.json().catch(() => null);
        const errMsg = errData?.error?.message || `HTTP ${res.status}`;
        if (model === models[models.length - 1]) {
          return { success: false, message: `Gemini API Error: ${errMsg}` };
        }
      }
    } catch (err: any) {
      if (model === models[models.length - 1]) {
        return { success: false, message: `Network error connecting to Gemini API: ${err.message || 'Failed to fetch'}` };
      }
    }
  }

  return { success: false, message: 'Could not connect to Gemini API.' };
}

/**
 * Extract structured property details from an unstructured WhatsApp message using Gemini AI
 */
export async function extractPropertyDetailsWithGemini(
  rawText: string,
  customApiKey?: string
): Promise<{
  title?: string;
  category?: 'flat' | 'plot' | 'house_villa' | 'shop' | 'commercial';
  transactionType?: 'resale' | 'rent';
  locality?: string;
  areaSqFt?: number;
  price?: string;
  priceNumeric?: number;
  ratePerSqFt?: number;
  bhk?: string;
  facing?: 'East' | 'North' | 'North-East' | 'West' | 'South';
  furnishing?: 'Unfurnished' | 'Semi-Furnished' | 'Fully Furnished';
  highlights?: string[];
  ownerName?: string;
  ownerPhone?: string;
} | null> {
  const apiKey = (customApiKey || getGeminiApiKey()).trim();
  if (!apiKey || !rawText || rawText.trim().length < 15) return null;

  const extractionPrompt = `You are an expert real estate data parser for Nagpur, Maharashtra.
Analyze the following unstructured WhatsApp message received from an owner or broker, and extract all property listing fields into pure JSON.

Message to parse:
"""
${rawText}
"""

Rules:
1. Return ONLY valid JSON with no markdown formatting or code fences.
2. Structure:
{
  "title": string,
  "category": "flat" | "plot" | "house_villa" | "shop" | "commercial",
  "transactionType": "resale" | "rent",
  "locality": string,
  "areaSqFt": number,
  "price": string,
  "priceNumeric": number,
  "ratePerSqFt": number | null,
  "bhk": string | null,
  "facing": "East" | "North" | "North-East" | "West" | "South" | null,
  "furnishing": "Unfurnished" | "Semi-Furnished" | "Fully Furnished" | null,
  "highlights": string[],
  "ownerName": string | null,
  "ownerPhone": string | null
}`;

  try {
    const rawResult = await callGeminiApi(extractionPrompt, apiKey);
    if (!rawResult?.text) return null;

    const cleaned = rawResult.text
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    return JSON.parse(cleaned);
  } catch (err) {
    console.warn('Gemini property extraction parsing error:', err);
    return null;
  }
}

/**
 * Smart fallback template generator when Gemini API key is absent or unreachable.
 * Incorporates the lead's exact name, locality, budget, and requirement.
 */
function getSmartFallbackReply(req: GeminiReplyRequest): string {
  const lower = (req.message || '').toLowerCase();
  const name = req.senderName || 'Sir/Ma\'am';
  const loc = req.locality || 'Nagpur';
  const budget = req.budget ? `(${req.budget})` : '';

  // Find real matching properties from dynamic knowledge base
  const kb = getKnowledgeBase();
  const matchedProp = kb.resaleInventory.find(
    (p) =>
      p.locality.toLowerCase().includes(loc.toLowerCase()) ||
      loc.toLowerCase().includes(p.locality.toLowerCase()) ||
      (req.propertyCategory && p.category === req.propertyCategory)
  );

  if (req.actionType === 'pitch') {
    if (matchedProp) {
      return `Namaste ${name}! 🙏 Aapke requirement ke anusaar ${matchedProp.locality} mein verified property available hai: *${matchedProp.title}* (${matchedProp.price}, ${matchedProp.areaSqFt} sq.ft, ${matchedProp.approvals}). Kya main layout aur photos WhatsApp karoon? - सरस्वती नगरी रिसेल डेस्क`;
    }
    if (req.propertyCategory === 'flat' || lower.includes('flat') || lower.includes('bhk')) {
      return `Namaste ${name}! 🙏 Humare paas ${loc} mein prime ready-to-move flats available hain aapke target budget ${budget || '₹45L - ₹75L'} ke andar. Sabhi properties verified clear-title aur NMRDA/RERA approved hain. Kya main aapko photos aur floor plan share karoon? - सरस्वती नगरी रिसेल डेस्क`;
    }
    return `Namaste ${name}! 🙏 Saraswati Nagri 11 (${loc}) mein NMRDA Sanctioned & RL Released residential plots available hain starting ₹2,500/sq.ft se ${budget}. Immediate registry aur 80-90% SBI/HDFC bank loan uplabdh hai. Kya main layout map aur rate sheet WhatsApp karoon?`;
  }

  if (req.actionType === 'site_visit' || lower.includes('visit') || lower.includes('sunday') || lower.includes('site') || lower.includes('dekhna')) {
    return `Namaste ${name}! 🙏 Hum har Sunday ko ${loc || 'Lonara & Besa'} ke liye free site visit organise karte hain AC company car pickup ke sath. Kya aap is Sunday morning 11:00 AM visit ke liye comfortable rahenge?`;
  }

  if (req.actionType === 'loan' || lower.includes('loan') || lower.includes('emi') || lower.includes('bank')) {
    return `Namaste ${name}! 🙏 Saraswati Nagri 11 aur Resale Desk properties par SBI, HDFC aur Bank of Maharashtra se 80% se 90% tak home loan pre-sanctioned hai. 30 saal tak flexible tenure aur lowest interest rate available hai. Kya aap loan eligibility check karwana chahenge?`;
  }

  if (req.actionType === 'pricing' || lower.includes('price') || lower.includes('rate') || lower.includes('cost') || lower.includes('kitna')) {
    return `Namaste ${name}! Saraswati Nagri 11 (Lonara) plotted layouts ₹2,500/sq.ft se start hote hain (1000 sq.ft plot ~ ₹25 Lakhs) with 14 prime amenities. Aur ${loc} corridor mein 2/3 BHK flats ₹45L - ₹75L ke range mein hain. Aapka preferred timeline kya hai?`;
  }

  if (req.isSeller || lower.includes('sell') || lower.includes('demand') || lower.includes('carpet area') || lower.includes('sqft')) {
    return `Namaste ${name}! 🙏 Saraswati Nagri Resale Desk par aapki property listing receive ho gayi hai. Humari verification team details review karke verified buyers ke sath match karegi. Kya iske documents (RL/Sanction) ready hain?`;
  }

  if (lower.includes('plot') || lower.includes('land') || lower.includes('layout')) {
    return `Namaste ${name}! 🙏 Saraswati Nagri 11 (Lonara, Koradi Road) aur ${loc} mein NMRDA Sanctioned & RL Approved plots available hain starting ₹2,500/sq.ft se, full bank loan ke sath. Aapka budget kya hai aur kitne sq.ft ka plot dekh rahe hain?`;
  }

  if (lower.includes('flat') || lower.includes('apartment') || lower.includes('bhk')) {
    return `Namaste ${name}! 🙏 ${loc} corridor mein ready-to-move 2 BHK & 3 BHK verified flats available hain (₹45L - ₹75L). Aapko immediate shifting ke liye chahiye ya investment ke liye?`;
  }

  return `Namaste ${name}! 🙏 Saraswati Nagri & Resale Desk Nagpur mein aapka swagat hai. Main Riya hoon. Aap ${loc} mein residential plot ya flat dekh rahe hain ${budget}, ya koi property sell karni hai?`;
}

/**
 * Generate Real Estate WhatsApp Reply using Google Gemini AI
 */
export async function generateGeminiRealEstateReply(req: GeminiReplyRequest): Promise<GeminiReplyResponse> {
  const apiKey = (req.customApiKey || getGeminiApiKey()).trim();

  // 1. Try real Gemini API if key is available
  if (apiKey) {
    try {
      const historyContext = req.recentHistory && req.recentHistory.length > 0
        ? `\nRECENT CONVERSATION HISTORY:\n${req.recentHistory.map(h => `${h.sender === 'agent' ? 'Riya' : 'Client'}: ${h.text}`).join('\n')}`
        : '';

      const actionPromptInstruction =
        req.actionType === 'pitch'
          ? 'TASK: Compose an attractive property pitch for this lead matching their budget and locality.'
          : req.actionType === 'site_visit'
          ? 'TASK: Invite the lead warmly for this Sunday\'s free site visit with company car pickup.'
          : req.actionType === 'loan'
          ? 'TASK: Explain 80-90% bank loan sanction from SBI/HDFC and invite them for loan paperwork verification.'
          : req.actionType === 'pricing'
          ? 'TASK: Explain property pricing (₹2,500/sqft for plots, ₹45L-₹75L for flats) and ask their timeline.'
          : 'TASK: Compose Riya\'s helpful, polite, and persuasive WhatsApp reply in 2-3 lines of natural Hinglish.';

      const dynamicKnowledge = getLiveKnowledgeBasePrompt();

      const userPrompt = `${SYSTEM_INSTRUCTION}

${dynamicKnowledge}

LEAD PROFILE:
- Client Name: ${req.senderName || 'Client'}
- Phone: ${req.senderPhone || 'Unknown'}
- Requirement / Intent: ${req.intent || 'Property Inquiry'}
- Preferred Locality: ${req.locality || 'Nagpur'}
- Target Budget: ${req.budget || 'Not specified'}
- Property Category: ${req.propertyCategory || 'Residential'}
- Lead Stage: ${req.leadStage || 'New Inquiry'}
- CRM Notes: ${req.notes || 'None'}
${historyContext}

INCOMING MESSAGE / CONTEXT:
"${req.message}"

${actionPromptInstruction}
Keep it within 2-4 sentences in natural Nagpur Hinglish (Hindi + English) with polite greeting and inviting call-to-action. Reference real properties or plotted layout details from the knowledge base where relevant.`;

      const aiRes = await callGeminiApi(userPrompt, apiKey);
      if (aiRes?.text) {
        return {
          replyText: aiRes.text,
          intent: detectIntent(req.message),
          confidence: 96,
          source: 'gemini_api',
          modelUsed: aiRes.model,
        };
      }
    } catch (err) {
      console.warn('Gemini API call warning, falling back to smart template:', err);
    }
  }

  // 2. High-quality smart template fallback (incorporates lead profile context)
  return {
    replyText: getSmartFallbackReply(req),
    intent: detectIntent(req.message),
    confidence: 88,
    source: 'fallback_template',
    modelUsed: 'smart_nagpur_engine',
  };
}

function detectIntent(text: string): GeminiReplyResponse['intent'] {
  const lower = (text || '').toLowerCase();
  if (lower.includes('visit') || lower.includes('dekhna') || lower.includes('timing')) return 'site_visit';
  if (lower.includes('rate') || lower.includes('price') || lower.includes('cost') || lower.includes('kitna')) return 'pricing';
  if (lower.includes('sell') || lower.includes('bechna') || lower.includes('carpet') || lower.includes('sqft')) return 'property_listing';
  if (lower.includes('problem') || lower.includes('complain') || lower.includes('fraud')) return 'complaint';
  if (lower.includes('plot') || lower.includes('flat') || lower.includes('bhk') || lower.includes('villa')) return 'inquiry';
  return 'general';
}

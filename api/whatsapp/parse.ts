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

function setCorsHeaders(res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, x-api-key, Authorization'
  );
}

const LOCALITIES = [
  { name: 'Besa', corridor: 'South Nagpur / Manewada Belt' },
  { name: 'Wardha Road', corridor: 'MIHAN / Metro Corridor' },
  { name: 'Manish Nagar', corridor: 'South Nagpur' },
  { name: 'Somalwada', corridor: 'Wardha Road Belt' },
  { name: 'Narendra Nagar', corridor: 'South Nagpur' },
  { name: 'Hingna Road', corridor: 'MIDC / Hingna Belt' },
  { name: 'Koradi Road', corridor: 'North Nagpur / Ring Road' },
  { name: 'Godhani', corridor: 'North-West Corridor' },
  { name: 'Lonara', corridor: 'Koradi Highway' },
  { name: 'Shankarpur', corridor: 'Beltarodi Extension' },
  { name: 'Beltarodi', corridor: 'Airport / Besa Belt' },
  { name: 'Dharampeth', corridor: 'West Nagpur (Prime)' },
  { name: 'Ramdaspeth', corridor: 'Central-West Nagpur' },
  { name: 'Civil Lines', corridor: 'Central Administrative' },
  { name: 'Pratap Nagar', corridor: 'Ring Road South-West' },
  { name: 'Kamptee Road', corridor: 'North-East Corridor' },
  { name: 'Umred Road', corridor: 'South-East Growth Belt' },
  { name: 'Katol Road', corridor: 'North-West Nagpur' },
  { name: 'MIHAN', corridor: 'IT & Aerospace SEZ' },
];

function parsePropertyText(rawText: string) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  const extracted: Record<string, any> = {};
  let score = 0;

  if (/\b(for rent|to let|lease|\/month|per month|kiraye|bhadya)\b/i.test(lower)) {
    extracted.transactionType = 'rent';
    score += 15;
  } else {
    extracted.transactionType = 'resale';
    score += 10;
  }

  if (/\b(plot|layout|khadan|open land|residential plot|commercial plot)\b/i.test(lower)) {
    extracted.category = 'plot';
    score += 25;
  } else if (/\b(shop|showroom|dukan|gala|retail space)\b/i.test(lower)) {
    extracted.category = 'shop';
    score += 25;
  } else if (/\b(flat|apartment|bhk|society|wing)\b/i.test(lower)) {
    extracted.category = 'flat';
    score += 25;
  } else if (/\b(villa|row house|bungalow|house|duplex)\b/i.test(lower)) {
    extracted.category = 'house_villa';
    score += 25;
  } else if (/\b(commercial|office|godown|warehouse)\b/i.test(lower)) {
    extracted.category = 'commercial';
    score += 25;
  } else if (/\b(farm|agricultural|farmhouse|shet)\b/i.test(lower)) {
    extracted.category = 'farmhouse';
    score += 25;
  } else {
    extracted.category = 'plot';
  }

  const bhkMatch = text.match(/\b([1-6])\s*(?:bhk|rk|bed|bedroom)\b/i);
  if (bhkMatch) {
    extracted.bhk = `${bhkMatch[1]} BHK`;
    score += 15;
  }

  const areaMatch = text.match(/(?:area|size)?[:\s]*(\d{3,5})\s*(?:sqft|sq\.ft|sq\s*ft|sq\s*feet|sft)\b/i);
  if (areaMatch) {
    const val = parseInt(areaMatch[1], 10);
    if (val >= 100 && val <= 100000) {
      extracted.areaSqFt = val;
      score += 20;
    }
  }

  const crMatch = text.match(/(?:rs\.?|₹|inr|price|demand)?[:\s]*(\d+(?:\.\d+)?)\s*(?:cr|crore)\b/i);
  const lakhMatch = text.match(/(?:rs\.?|₹|inr|price|demand)?[:\s]*(\d+(?:\.\d+)?)\s*(?:l|lac|lakh|lakhs)\b/i);
  if (crMatch) {
    const crVal = parseFloat(crMatch[1]);
    extracted.priceNumeric = Math.round(crVal * 10_000_000);
    extracted.price = `₹${crVal} Cr`;
    score += 20;
  } else if (lakhMatch) {
    const lVal = parseFloat(lakhMatch[1]);
    extracted.priceNumeric = Math.round(lVal * 100_000);
    extracted.price = `₹${lVal} Lakhs`;
    score += 20;
  }

  for (const loc of LOCALITIES) {
    if (lower.includes(loc.name.toLowerCase())) {
      extracted.locality = loc.name;
      extracted.corridor = loc.corridor;
      score += 20;
      break;
    }
  }

  const phoneMatch = text.match(/(?:\+91[\s-]?)?([6-9]\d{9})\b/);
  if (phoneMatch) {
    extracted.ownerPhone = phoneMatch[1];
    score += 10;
  }

  extracted.legalStatus = {
    nmrdaApproved: lower.includes('nmrda'),
    rlAvailable: lower.includes('rl'),
    reraRegistered: lower.includes('rera'),
    clearTitle: true,
    loanEligible: lower.includes('loan') || lower.includes('rl') || lower.includes('nmrda'),
  };

  return { confidenceScore: Math.min(100, score), extractedFields: extracted };
}

export default async function handler(req: any, res: any) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method === 'GET') {
    return res.status(200).json({
      status: 'active',
      service: 'WhatsApp Property Parser & Auto-Register API',
      usage: 'POST /api/whatsapp/parse with { text: "Selling 350 sqft shop in Dharampeth..." } or { message: "...", autoSave: true }',
    });
  }

  if (req.method === 'POST') {
    try {
      const body = req.body || {};
      const rawText = body.text || body.message || body.content || (typeof body === 'string' ? body : '');

      if (!rawText || typeof rawText !== 'string' || !rawText.trim()) {
        return res.status(400).json({ success: false, error: 'Text or message string is required in request body' });
      }

      const parsed = parsePropertyText(rawText);
      const shouldAutoSave = Boolean(body.autoSave || body.save || body.registerProperty || body.autoRegister);

      let savedProperty: any = null;
      let propertyCode: string | null = null;
      let leadId: string | null = null;

      if (shouldAutoSave && parsed.confidenceScore >= 20) {
        const fields = parsed.extractedFields;
        propertyCode = `NP-${Math.floor(1000 + Math.random() * 9000)}`;
        const now = new Date().toISOString();
        const typeLabel =
          fields.category === 'plot' ? 'Plot' : fields.category === 'shop' ? 'Commercial Shop' : 'Property';
        const title = fields.title || `${fields.bhk || ''} ${typeLabel} in ${fields.locality || 'Nagpur'}`.trim();
        const ownerPhone = String(fields.ownerPhone || body.phone || '').replace(/\D/g, '').slice(-10);

        const propertyPayload = {
          property_code: propertyCode,
          title,
          transaction_type: fields.transactionType || 'resale',
          category: fields.category || 'flat',
          locality: fields.locality || 'Besa',
          corridor: fields.corridor || 'South Nagpur',
          address: fields.address || `${fields.locality || 'Besa'}, Nagpur`,
          price: fields.price || (fields.priceNumeric ? `₹${(fields.priceNumeric / 100000).toFixed(1)} Lakh` : 'Price on Request'),
          price_numeric: fields.priceNumeric || 0,
          rate_per_sqft: fields.ratePerSqFt || null,
          area_sqft: fields.areaSqFt || 1000,
          carpet_area_sqft: fields.areaSqFt ? Math.round(fields.areaSqFt * 0.76) : null,
          bhk: fields.bhk || null,
          facing: 'East',
          furnishing: 'Semi-Furnished',
          status: 'available',
          is_verified: true,
          legal_status: fields.legalStatus,
          amenities: ['Tar Road', 'Water Line', 'Security'],
          highlights: ['Auto-registered via WhatsApp API', `${fields.locality || 'Nagpur'} Location`],
          images: ['https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=1000&q=80'],
          description: `Auto-registered via WhatsApp API:\n${rawText}`,
          owner: {
            name: body.name || 'Owner',
            phone: ownerPhone ? `+91 ${ownerPhone}` : '',
            whatsapp: ownerPhone ? `+91 ${ownerPhone}` : '',
            negotiable: true,
          },
          created_at: now,
          updated_at: now,
        };

        const { data: propData } = await supabase
          .from('resale_properties')
          .insert(propertyPayload)
          .select('*')
          .maybeSingle();

        savedProperty = propData || propertyPayload;

        if (ownerPhone) {
          const { data: newLead } = await supabase
            .from('leads')
            .insert({
              name: body.name || `WhatsApp ${ownerPhone}`,
              phone: ownerPhone,
              whatsapp: ownerPhone,
              entity: 'Saraswati Nagri',
              source: 'WhatsApp',
              property_type: 'Wants to Sell Their Property (House/Villa/Farm)',
              plot_interest: title,
              location_preference: fields.locality || 'Nagpur',
              budget_min: fields.priceNumeric || 0,
              budget_max: fields.priceNumeric || 0,
              status: 'New Inquiry',
              notes: `[Auto-registered from WhatsApp message: ${propertyCode} - ${title}]`,
              created_at: now,
              updated_at: now,
            })
            .select('id')
            .maybeSingle();
          if (newLead?.id) leadId = newLead.id;
        }
      }

      return res.status(200).json({
        success: true,
        confidenceScore: parsed.confidenceScore,
        property: parsed.extractedFields,
        ...(shouldAutoSave
          ? {
              autoSaved: Boolean(savedProperty),
              propertyCode,
              savedProperty,
              associatedLeadId: leadId,
            }
          : {}),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || 'Parser error' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

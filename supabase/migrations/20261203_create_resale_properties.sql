-- Create shared Resale Properties inventory table in Supabase (bdrmbhbzlbudpfvqdjga)
CREATE TABLE IF NOT EXISTS public.resale_properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_code TEXT UNIQUE,
  title TEXT NOT NULL,
  transaction_type TEXT NOT NULL DEFAULT 'resale' CHECK (transaction_type IN ('resale', 'rent')),
  category TEXT NOT NULL DEFAULT 'flat' CHECK (category IN ('flat', 'house_villa', 'plot', 'shop', 'commercial', 'farmhouse')),
  locality TEXT NOT NULL,
  corridor TEXT NOT NULL DEFAULT 'South Nagpur',
  address TEXT NOT NULL,
  landmark TEXT,
  maps_url TEXT,
  price TEXT NOT NULL,
  price_numeric BIGINT NOT NULL DEFAULT 0,
  rate_per_sqft INTEGER,
  maintenance_monthly INTEGER DEFAULT 0,
  area_sqft INTEGER NOT NULL DEFAULT 0,
  carpet_area_sqft INTEGER,
  bhk TEXT,
  bathrooms INTEGER DEFAULT 2,
  balconies INTEGER DEFAULT 1,
  floor TEXT,
  furnishing TEXT DEFAULT 'Semi-Furnished',
  facing TEXT DEFAULT 'East',
  age_of_property TEXT DEFAULT 'Ready to Move',
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'under_discussion', 'token_received', 'sold', 'rented')),
  is_verified BOOLEAN NOT NULL DEFAULT true,
  verification_badge TEXT,
  legal_status JSONB NOT NULL DEFAULT '{}'::jsonb,
  amenities TEXT[] NOT NULL DEFAULT '{}',
  highlights TEXT[] NOT NULL DEFAULT '{}',
  images TEXT[] NOT NULL DEFAULT '{}',
  description TEXT NOT NULL DEFAULT '',
  owner JSONB NOT NULL DEFAULT '{}'::jsonb,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.resale_properties ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS resale_properties_select ON public.resale_properties;
CREATE POLICY resale_properties_select ON public.resale_properties FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_active = true));

DROP POLICY IF EXISTS resale_properties_insert ON public.resale_properties;
CREATE POLICY resale_properties_insert ON public.resale_properties FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_active = true));

DROP POLICY IF EXISTS resale_properties_update ON public.resale_properties;
CREATE POLICY resale_properties_update ON public.resale_properties FOR UPDATE
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_active = true));

DROP POLICY IF EXISTS resale_properties_delete ON public.resale_properties;
CREATE POLICY resale_properties_delete ON public.resale_properties FOR DELETE
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Super Admin', 'Admin', 'Sales Manager', 'Operational Manager')));

NOTIFY pgrst, 'reload schema';

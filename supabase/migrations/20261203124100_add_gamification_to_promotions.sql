-- Migration: Adiciona suporte a gamificação no módulo de Promoções
ALTER TABLE public.promo_campaigns 
ADD COLUMN IF NOT EXISTS campaign_type VARCHAR(50) DEFAULT 'standard' NOT NULL,
ADD COLUMN IF NOT EXISTS gamification_config JSONB DEFAULT '{}'::jsonb;

ALTER TABLE public.promo_campaigns 
ADD CONSTRAINT promo_campaigns_type_check 
CHECK (campaign_type IN ('standard', 'roulette', 'scratch_card'));

COMMENT ON COLUMN public.promo_campaigns.campaign_type IS 'Tipo da campanha: standard, roulette, scratch_card';
COMMENT ON COLUMN public.promo_campaigns.gamification_config IS 'Configurações visuais e regras';
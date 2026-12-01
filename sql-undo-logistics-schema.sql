-- ============================================================
-- Limpeza: remover schema logistics criado na etapa anterior
-- Executar no: Supabase SQL Editor
-- AVISO: so execute se nenhum dado foi inserido em logistics.shipping_methods
-- ============================================================

-- Remove politicas
drop policy if exists "shipping_methods_store_isolation" on logistics.shipping_methods;

-- Remove trigger
drop trigger if exists shipping_methods_updated_at on logistics.shipping_methods;

-- Remove funcao
drop function if exists logistics.set_updated_at();

-- Remove tabela
drop table if exists logistics.shipping_methods;

-- Remove schema (so se estiver vazio)
drop schema if exists logistics;

-- Confirma estrutura atual do gestor
select 'public.gestor_shipping_options' as tabela, count(*) as registros
from public.gestor_shipping_options;
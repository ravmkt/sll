import React, { useEffect, useState } from 'react';
import {
  Play,
  Store,
  Globe,
  Mail,
  Layers,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Loader2,
  User,
  MessageCircle,
  Image as ImageIcon,
  Tag,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SLLDatabaseService, StorePayload } from '@/services/SLLDatabaseService';
import { useNavigate } from 'react-router-dom';
import { useLoja } from '@/contexts/LojaContext';
import { useAuth } from '@/contexts/AuthContext';

const LOGO_SRC = '/assets/sll-hub-logo-quadrado.png';
const LOGO_BUCKET = 'store-assets';

const PLATAFORMAS = [
  'Bagy',
  'Cartpanda',
  'Ideris',
  'Loja Integrada',
  'Nuvemshop',
  'Shopify',
  'Tray',
  'WooCommerce',
  'Yampi',
  'Outra',
];

const formatAndSanitizeUrl = (inputUrl: string): string => {
  let cleaned = inputUrl.trim().toLowerCase();
  cleaned = cleaned.replace(/^\/+/, '');
  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  } else if (cleaned.startsWith('http://')) {
    cleaned = cleaned.replace('http://', 'https://');
  }
  return cleaned.replace(/\/+$/, '');
};

export const OnboardingModal: React.FC = () => {
  const { needsOnboarding, setStoreManually } = useLoja();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [sectors, setSectors] = useState<any[]>([]);
  const [selectedSectorId, setSelectedSectorId] = useState<string>('');

  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string>('');

  const [formData, setFormData] = useState<StorePayload>({
    name: '',
    url: '',
    platform: '',
    contact_email: '',
    contact_name: '',
    owner_contact_email: '',
    whatsapp_number: '',
    whatsapp_message_template: 'Olá! Tenho interesse nesse produto que vi no vídeo: {{story_title}}',
    logo_url: null,
    sector_id: null,
  });

  useEffect(() => {
    if (!needsOnboarding) return;
    SLLDatabaseService.getSectors()
      .then(setSectors)
      .catch(() => setSectors([]));
  }, [needsOnboarding]);

  // Pré-preenche responsável e e-mails com os dados do cadastro
  useEffect(() => {
    if (!user) return;
    const meta: any = user.user_metadata || {};
    const fullName = String(meta.nome_completo || meta.full_name || meta.name || '').trim();
    const mail = String(user.email || '').trim();
    setFormData((prev) => ({
      ...prev,
      contact_name: prev.contact_name || fullName,
      contact_email: prev.contact_email || mail,
      owner_contact_email: prev.owner_contact_email || mail,
    }));
  }, [user?.id]);
    const [skipModal, setSkipModal] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('sll_setup_dismissed_v1') === '1'
        || window.sessionStorage.getItem('sll_onboarding_skip') === '1';
    } catch {
      return false;
    }
  });
  const handlePularSetup = () => {
    try {
      window.localStorage.setItem('sll_setup_dismissed_v1', '1');
      window.sessionStorage.setItem('sll_onboarding_skip', '1');
      const rawStores = window.localStorage.getItem('sll_setup_skipped_stores_v1');
      const arr = rawStores ? JSON.parse(rawStores) : [];
      const set = new Set<string>(Array.isArray(arr) ? arr : []);
      set.add('skip_all');
      window.localStorage.setItem('sll_setup_skipped_stores_v1', JSON.stringify(Array.from(set)));
    } catch {}
    setSkipModal(true);
  };
  if (!needsOnboarding || skipModal) return null;

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setErrorMsg('Formato de imagem inválido. Use JPG, PNG ou WEBP.');
      return;
    }
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
  };

  const validateStep2 = () => {
    if (!formData.name.trim()) return 'O nome da loja é obrigatório.';
    if (!formData.url.trim() || !formData.platform) return 'Informe o domínio ou URL da sua loja.';
    if (!formData.contact_name.trim()) return 'Informe o nome do responsável pela loja.';
    if (!formData.contact_email.trim() || !formData.contact_email.includes('@'))
      return 'Informe um e-mail de atendimento válido.';
    if (!formData.owner_contact_email.trim() || !formData.owner_contact_email.includes('@'))
      return 'Informe o e-mail do dono da loja.';
    if (!selectedSectorId) return 'Selecione o setor da sua loja.';
    return '';
  };

  const validateStep3 = () => {
    if (!formData.whatsapp_number.trim()) return 'Informe o número de WhatsApp para contato.';
    if (!formData.whatsapp_message_template.trim()) return 'Informe a mensagem padrão de contato.';
    return '';
  };

  const handleNextStep = () => {
    setErrorMsg('');

    if (step === 2) {
      const err = validateStep2();
      if (err) {
        setErrorMsg(err);
        return;
      }
      setFormData((prev) => ({ ...prev, url: formatAndSanitizeUrl(prev.url) }));
    }

    if (step === 3) {
      const err = validateStep3();
      if (err) {
        setErrorMsg(err);
        return;
      }
    }

    setStep((prev) => Math.min(prev + 1, 4));
  };

  const handlePrevStep = () => {
    setErrorMsg('');
    setStep((prev) => Math.max(prev - 1, 1));
  };

  const handleFinishSetup = async () => {
    try {
      setLoading(true);
      setErrorMsg('');

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Sessão expirada. Faça login novamente.');

      let finalLogoUrl: string | null = null;

      if (logoFile) {
        const fileExt = logoFile.name.split('.').pop();
        const fileName = `logos/logo-${Date.now()}.${fileExt}`;
        const { error: uploadError } = await supabase.storage
          .from(LOGO_BUCKET)
          .upload(fileName, logoFile, {
            cacheControl: '3600',
            upsert: true,
            contentType: logoFile.type,
          });

        if (uploadError) {
          console.error('Erro ao subir logo:', uploadError);
        } else {
          const { data } = supabase.storage.from(LOGO_BUCKET).getPublicUrl(fileName);
          finalLogoUrl = data.publicUrl;
        }
      }

      const finalPayload: StorePayload = {
        ...formData,
        url: formatAndSanitizeUrl(formData.url),
        logo_url: finalLogoUrl,
        sector_id: selectedSectorId || null,
      };

      const newStore = await SLLDatabaseService.createInitialStore(user.id, finalPayload);
      setStoreManually(newStore);
      navigate('/dashboard/modules/vidlytics', { replace: true });
    } catch (err: any) {
      console.error('Falha ao concluir setup inicial:', err);
      setErrorMsg(err?.message || 'Erro ao criar a loja. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4 animate-fade-in">
      <div className="w-full max-w-2xl bg-white dark:bg-[#111524] rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">

        <div className="px-8 pt-8 pb-4 border-b border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[color:var(--sll-b-brand)]" />
              <span className="text-xs font-black uppercase tracking-wider text-[color:var(--sll-b-brand)]">
                Setup Inicial • SLL Hub
              </span>
            </div>
            <span className="text-xs font-bold text-slate-400">Passo {step} de 4</span>
          </div>

          <div className="grid grid-cols-4 gap-2 mt-4">
            <div className={`h-1.5 rounded-full transition-all duration-300 ${step >= 1 ? 'bg-[color:var(--sll-b-brand)]' : 'bg-slate-100 dark:bg-slate-800'}`} />
            <div className={`h-1.5 rounded-full transition-all duration-300 ${step >= 2 ? 'bg-[color:var(--sll-b-brand)]' : 'bg-slate-100 dark:bg-slate-800'}`} />
            <div className={`h-1.5 rounded-full transition-all duration-300 ${step >= 3 ? 'bg-[color:var(--sll-b-brand)]' : 'bg-slate-100 dark:bg-slate-800'}`} />
            <div className={`h-1.5 rounded-full transition-all duration-300 ${step >= 4 ? 'bg-[#fd8539]' : 'bg-slate-100 dark:bg-slate-800'}`} />
          </div>
        </div>

        <div className="p-8 flex-1 min-h-[420px] overflow-y-auto max-h-[70vh]">
          {errorMsg && (
            <div className="mb-6 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-bold text-rose-600 dark:text-rose-400">
              {errorMsg}
            </div>
          )}

          {/* PASSO 1: BOAS-VINDAS */}
          {step === 1 && (
            <div className="flex flex-col items-center text-center space-y-2">
              <div className="flex items-center justify-center w-full py-0 -mt-2">
                <img
                  src={LOGO_SRC}
                  alt="SLL Hub"
                  className="w-64 sm:w-72 h-auto max-h-40 object-contain drop-shadow-sm"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = '/assets/sll-hub-logo-quadrado.png';
                  }}
                />
              </div>
              <div>
                <h3 className="text-2xl font-black text-slate-900 dark:text-white">
                  Boas-vindas ao ecossistema SLL
                </h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Vamos configurar a sua loja para liberar os recursos e aplicativos contratados na plataforma.
                </p>
              </div>
              <div className="w-full aspect-video rounded-2xl bg-slate-900 border border-slate-200 dark:border-slate-800 relative overflow-hidden flex items-center justify-center group shadow-inner mt-2">
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20" />
                <div className="w-14 h-14 rounded-full bg-white/95 text-slate-950 flex items-center justify-center shadow-lg transition-transform group-hover:scale-110 cursor-pointer">
                  <Play size={20} className="fill-slate-950 ml-1" />
                </div>
                <span className="absolute bottom-4 left-4 text-xs font-bold text-white tracking-wide">
                  Tutorial: Como conectar sua loja em 2 minutos
                </span>
              </div>
            </div>
          )}

          {/* PASSO 2: DADOS DA LOJA */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-xl font-black text-slate-900 dark:text-white">
                  Identificação da sua Loja
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Esses dados vincularão as métricas, catálogo e recursos de todos os módulos da sua conta.
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Nome Comercial da Loja *
                  </label>
                  <div className="relative">
                    <Store size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Ex: Minha Loja Store"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-[color:var(--sll-b-brand)] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    URL ou Domínio da Loja *
                  </label>
                  <div className="relative">
                    <Globe size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="ex: minhaloja.com.br"
                      value={formData.url}
                      onChange={(e) => setFormData({ ...formData, url: e.target.value })}
                      className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-[color:var(--sll-b-brand)] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Plataforma de E-commerce
                    </label>
                    <div className="relative">
                      <Layers size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <select
                        value={formData.platform}
                        onChange={(e) => setFormData({ ...formData, platform: e.target.value })}
                        className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-[color:var(--sll-b-brand)] dark:bg-slate-900 dark:text-white cursor-pointer"
                      >
                        <option value="">Selecione sua plataforma</option>
{PLATAFORMAS.map((plat) => (
                          <option key={plat} value={plat}>{plat}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Setor da Loja *
                    </label>
                    <div className="relative">
                      <Tag size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <select
                        value={selectedSectorId}
                        onChange={(e) => setSelectedSectorId(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-[color:var(--sll-b-brand)] dark:bg-slate-900 dark:text-white cursor-pointer"
                      >
                        <option value="">Selecione...</option>
                        {sectors.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Nome do Contato/Responsável *
                  </label>
                  <div className="relative">
                    <User size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Ex: Annellyse Moreira"
                      value={formData.contact_name}
                      onChange={(e) => setFormData({ ...formData, contact_name: e.target.value })}
                      className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-[color:var(--sll-b-brand)] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      E-mail de Atendimento *
                    </label>
                    <div className="relative">
                      <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="email"
                        placeholder="contato@sualoja.com.br"
                        value={formData.contact_email}
                        onChange={(e) => setFormData({ ...formData, contact_email: e.target.value })}
                        className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-[color:var(--sll-b-brand)] dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      E-mail do Dono da Loja *
                    </label>
                    <div className="relative">
                      <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="email"
                        placeholder="dono@sualoja.com.br"
                        value={formData.owner_contact_email}
                        onChange={(e) => setFormData({ ...formData, owner_contact_email: e.target.value })}
                        className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-[color:var(--sll-b-brand)] dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* PASSO 3: WHATSAPP + LOGO */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-xl font-black text-slate-900 dark:text-white">
                  Contato e Identidade Visual
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Usado nos botões de WhatsApp dos vídeos e na exibição da marca.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Número do WhatsApp *
                </label>
                <div className="relative">
                  <MessageCircle size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="tel"
                    placeholder="5545999999999"
                    value={formData.whatsapp_number}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        whatsapp_number: e.target.value.replace(/[^\d+\-() ]/g, ''),
                      })
                    }
                    className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-[color:var(--sll-b-brand)] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">Com código do país e DDD (Ex: 5545999999999).</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Mensagem Padrão de Contato *
                </label>
                <textarea
                  rows={3}
                  value={formData.whatsapp_message_template}
                  onChange={(e) => setFormData({ ...formData, whatsapp_message_template: e.target.value })}
                  className="w-full px-4 py-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-[color:var(--sll-b-brand)] dark:bg-slate-900 dark:text-white resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Logo da Loja (opcional)
                </label>
                <div className="flex items-center gap-4">
                  <div className="h-16 w-16 rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                    {logoPreview ? (
                      <img src={logoPreview} className="w-full h-full object-cover" alt="Logo" />
                    ) : (
                      <ImageIcon className="w-6 h-6 text-slate-400" />
                    )}
                  </div>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleLogoChange}
                    className="flex-1 text-xs font-bold text-slate-600 dark:text-slate-300 file:mr-3 file:px-4 file:py-2 file:rounded-xl file:border-0 file:bg-[color:var(--sll-b-brand)] file:text-white file:font-black file:text-xs file:cursor-pointer cursor-pointer"
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">Pode enviar depois em Configurações, se preferir.</p>
              </div>
            </div>
          )}

          {/* PASSO 4: RESUMO */}
          {step === 4 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-xl font-black text-slate-900 dark:text-white">
                  Confirmar dados da Loja
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Revise as informações abaixo antes de concluir:
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3 max-h-64 overflow-y-auto">
                {[
                  ['Nome da Loja', formData.name],
                  ['URL', formData.url],
                  ['Plataforma', formData.platform],
                  ['Setor', sectors.find((s) => s.id === selectedSectorId)?.name || '-'],
                  ['Contato', formData.contact_name],
                  ['E-mail Atendimento', formData.contact_email],
                  ['E-mail do Dono', formData.owner_contact_email],
                  ['WhatsApp', formData.whatsapp_number],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-slate-800 last:border-0 last:pb-0">
                    <span className="text-xs font-bold text-slate-500">{label}:</span>
                    <span className="text-sm font-black text-slate-900 dark:text-white text-right">{value}</span>
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 flex items-center gap-3">
                <CheckCircle2 size={20} className="text-emerald-600 shrink-0" />
                <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  Sua loja será configurada e conectada a todos os módulos contratados.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-8 py-5 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {step === 1 ? (
              <button
                type="button"
                onClick={handlePularSetup}
                className="cursor-pointer text-xs font-medium text-slate-400 underline-offset-4 hover:text-slate-600 hover:underline"
              >
                Pular
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Voltar
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            {step < 4 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#0094EB] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#007ec7]"
              >
                <span>{step === 1 ? 'Começar Configuração' : 'Continuar'}</span>
                <span aria-hidden="true">→</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={handleFinishSetup}
                className="flex items-center gap-2 px-6 py-2.5 bg-[#fd8539] hover:bg-[#e07128] text-white rounded-xl text-xs font-black shadow-md shadow-orange-500/20 transition-all cursor-pointer disabled:opacity-50"
              >
                {loading ? <Loader2 size={16} className="animate-spin" /> : null}
                {loading ? 'Criando Loja...' : 'Criar Minha Loja e Acessar Hub'}
              </button>
            )}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
};



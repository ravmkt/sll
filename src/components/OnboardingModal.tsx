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
  const [skipModal, setSkipModal] = useState<boolean>(() => { try { return window.localStorage.getItem('sll_setup_dismissed_v1') === '1'; } catch { return false; } });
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
  if (!needsOnboarding || (typeof window !== 'undefined' && window.localStorage.getItem('sll_setup_skipped_stores_v1')?.includes('skip_all'))) return null;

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
    <div className="flex w-full items-center justify-between gap-4">
              <button
                type="button"
                onClick={handlePularSetup}
                className="cursor-pointer text-xs font-medium text-slate-400 underline-offset-4 hover:text-slate-600 hover:underline"
              >
                Pular
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#0094EB] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#007ec7]"
              >
                <span>{step === 1 ? 'Começar Configuração' : 'Continuar'}</span>
                <span aria-hidden="true">→</span>
              </button>
            </div>
        </div>
      </div>
    </div>
  );
};




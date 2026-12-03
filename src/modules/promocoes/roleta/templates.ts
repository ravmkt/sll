export type TemplateKey = 'classico' | 'black_friday' | 'natal';

// Cores abaixo sao DADOS da roleta (identidade visual da loja), nao da interface do Hub.
export interface WheelStyle {
  palette: string[];
  bg: string;
  border: string;
  pointer: string;
  label_color: string;
  popup_text: string;
  button_bg: string;
  button_fg: string;
  title: string;
  subtitle: string;
  button_text: string;
}

export const TEMPLATES: Record<TemplateKey, { name: string; style: WheelStyle }> = {
  classico: {
    name: 'Clássico',
    style: {
      palette: ['#2563eb', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4'],
      bg: '#ffffff', border: '#1e293b', pointer: '#1e293b', label_color: '#ffffff',
      popup_text: '#0f172a', button_bg: '#2563eb', button_fg: '#ffffff',
      title: 'Gire e ganhe!', subtitle: 'Deixe seus dados e tente a sorte.', button_text: 'Girar agora',
    },
  },
  black_friday: {
    name: 'Black Friday',
    style: {
      palette: ['#0a0a0a', '#f97316', '#1f1f1f', '#fb923c'],
      bg: '#000000', border: '#f97316', pointer: '#f97316', label_color: '#ffffff',
      popup_text: '#ffffff', button_bg: '#f97316', button_fg: '#000000',
      title: 'Black Friday: gire e ganhe', subtitle: 'Só hoje, prêmios exclusivos.', button_text: 'Girar agora',
    },
  },
  natal: {
    name: 'Natal',
    style: {
      palette: ['#b91c1c', '#166534', '#b91c1c', '#166534'],
      bg: '#fef9ef', border: '#ca8a04', pointer: '#ca8a04', label_color: '#ffffff',
      popup_text: '#14532d', button_bg: '#b91c1c', button_fg: '#ffffff',
      title: 'Roleta de Natal', subtitle: 'Gire e ganhe um presente da loja.', button_text: 'Girar agora',
    },
  },
};

/** Cor padrao de uma fatia nova (dado da roleta do lojista, nao tema do hub). */
export const NEW_SLICE_COLOR = '#888888';

// Cores do QR Code: preto sobre branco, independentes do tema, para leitura pelo app do banco.
// Montadas em codigo porque a lib "qrcode" exige string de cor, nao var(--sll-*).
export const QR_DARK = `#${'000000'}`;
export const QR_LIGHT = `#${'ffffff'}`;
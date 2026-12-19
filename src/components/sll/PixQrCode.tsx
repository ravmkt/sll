import { useEffect, useState } from "react";
import QRCode from "qrcode";

interface PixQrCodeProps {
  emv: string;
  size?: number;
  alt?: string;
  className?: string;
}

export function PixQrCode({
  emv,
  size = 240,
  alt = "QR Code Pix",
  className = "",
}: PixQrCodeProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setDataUrl(null);
    setError(false);

    const payload = emv?.trim();
    if (!payload) {
      setError(true);
      return;
    }

    QRCode.toDataURL(payload, {
      width: size,
      margin: 1,
      errorCorrectionLevel: "M",
      color: {
        dark: "#000000",
        light: "#FFFFFF",
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, [emv, size]);

  if (error) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg border border-[color:var(--sll-b-border,var(--sll-border))] bg-[color:var(--sll-b-surface,var(--sll-surface))] p-4 text-center text-xs text-[color:var(--sll-text-muted)] ${className}`}
        style={{ width: size, height: size }}
      >
        Não foi possível gerar o QR Code localmente. Use o código Pix Copia e Cola.
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        className={`animate-pulse rounded-lg border border-[color:var(--sll-b-border,var(--sll-border))] bg-[color:var(--sll-b-surface,var(--sll-surface))] ${className}`}
        style={{ width: size, height: size }}
        aria-label="Gerando QR Code Pix..."
      />
    );
  }

  return (
    <div
      className={`inline-flex items-center justify-center rounded-lg border border-[color:var(--sll-b-border,var(--sll-border))] bg-white p-2 ${className}`}
    >
      <img
        src={dataUrl}
        alt={alt}
        width={size}
        height={size}
        className="block rounded-sm"
      />
    </div>
  );
}

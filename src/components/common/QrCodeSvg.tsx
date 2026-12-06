import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  label?: string;
}

export const QrCodeSvg: React.FC<QrCodeSvgProps> = ({ value, size = 180, label }) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      color: {
        dark: '#064e3b',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) {
          setDataUrl(url);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to generate QR code');
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-700">
        {error}
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse"
      />
    );
  }

  return (
    <div className="inline-flex flex-col items-center gap-2 p-3 rounded-2xl bg-white border border-emerald-900/15 shadow-sm">
      <img
        src={dataUrl}
        alt={label || 'QR Verification Code'}
        width={size}
        height={size}
        className="rounded-lg block"
      />
    </div>
  );
};

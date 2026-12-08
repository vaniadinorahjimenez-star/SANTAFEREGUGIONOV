import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Maximize2,
  Minimize2,
  Share,
  Smartphone,
  Tablet,
  X,
} from 'lucide-react';
import { BranchId } from '../../types';

export type AutocobroOrientationMode = 'auto' | 'vertical' | 'horizontal';

interface AutocobroAppInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  branch: BranchId;
  orientationMode: AutocobroOrientationMode;
  standalone: boolean;
  isInstallable: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isFullscreen: boolean;
  canFullscreen: boolean;
  onInstallAndroid: () => Promise<boolean>;
  onToggleFullscreen: () => Promise<boolean>;
}

export const AutocobroAppInstallModal: React.FC<AutocobroAppInstallModalProps> = ({
  isOpen,
  onClose,
  branch,
  orientationMode,
  standalone,
  isInstallable,
  isIOS,
  isAndroid,
  isFullscreen,
  canFullscreen,
  onInstallAndroid,
  onToggleFullscreen,
}) => {
  const [platformTab, setPlatformTab] = useState<'android' | 'ipad'>(
    isIOS ? 'ipad' : 'android'
  );
  const [copied, setCopied] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installDone, setInstallDone] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPlatformTab(isIOS ? 'ipad' : 'android');
      setInstallDone(false);
    }
  }, [isOpen, isIOS]);

  if (!isOpen) return null;

  const kioskUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?vista=autocobro&sucursal=${branch}${
          orientationMode !== 'auto' ? `&orientacion=${orientationMode}` : ''
        }`
      : `?vista=autocobro&sucursal=${branch}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(kioskUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {}
  };

  const handleInstallClick = async () => {
    try {
      localStorage.setItem('santafe_pwa_autocobro_mode', 'true');
      localStorage.setItem('santafe_active_branch', branch);
      localStorage.setItem('santafe_autocobro_orientation', orientationMode);
    } catch {}

    setInstalling(true);
    try {
      const ok = await onInstallAndroid();
      if (ok) {
        setInstallDone(true);
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleOpenKioskUrl = () => {
    try {
      localStorage.setItem('santafe_pwa_autocobro_mode', 'true');
      localStorage.setItem('santafe_active_branch', branch);
      localStorage.setItem('santafe_autocobro_orientation', orientationMode);
    } catch {}
    window.location.href = kioskUrl;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Instalar App de Autocobro"
    >
      <div className="w-full max-w-lg rounded-3xl bg-white border-2 border-amber-300 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="px-4 py-3.5 bg-gradient-to-r from-[#FFF2E6] to-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="Ícono Autocobro"
              className="w-11 h-11 rounded-2xl border border-amber-300 shadow-xs shrink-0"
            />
            <div className="min-w-0">
              <h3 className="text-lg font-black text-black leading-tight">
                App de Autocobro (Sin Navegador)
              </h3>
              <p className="text-xs font-bold text-amber-900/85 truncate">
                Se instala como app en Android y iPad en pantalla completa
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-black hover:bg-amber-200/70 transition-colors cursor-pointer shrink-0"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Selector Android / iPad */}
        <div className="px-4 pt-3 shrink-0">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-amber-100/80 border border-amber-300">
            <button
              type="button"
              onClick={() => setPlatformTab('android')}
              className={`h-11 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                platformTab === 'android'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-amber-950 hover:bg-white/70'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              App Android {isAndroid ? '(Este equipo)' : ''}
            </button>
            <button
              type="button"
              onClick={() => setPlatformTab('ipad')}
              className={`h-11 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                platformTab === 'ipad'
                  ? 'bg-[#D95D39] text-white shadow-xs'
                  : 'text-amber-950 hover:bg-white/70'
              }`}
            >
              <Tablet className="w-4 h-4" />
              App iPad {isIOS ? '(Este equipo)' : ''}
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          {platformTab === 'android' ? (
            <div className="space-y-3">
              {installDone ? (
                <div className="p-3.5 rounded-2xl bg-emerald-50 border-2 border-emerald-300 text-emerald-950 text-sm font-bold">
                  ¡Listo! Ya se instaló la app <strong>Autocobro</strong> en tu Android. Ábrela desde el ícono del bolillito en tu pantalla de inicio: abrirá directa sin navegador ni barra de dirección.
                </div>
              ) : isInstallable ? (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  disabled={installing}
                  className="w-full h-14 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-black text-lg flex items-center justify-center gap-2.5 shadow-md transition-all cursor-pointer active:scale-[0.98]"
                >
                  <Download className="w-6 h-6" />
                  {installing ? 'Instalando App...' : 'Instalar App en Android ahora'}
                </button>
              ) : (
                <div className="p-3.5 rounded-2xl bg-emerald-50 border-2 border-emerald-200 space-y-2 text-sm text-emerald-950">
                  <div className="font-black text-base text-emerald-900">
                    Instalar en tablet Android (sin navegador):
                  </div>
                  <ol className="space-y-1.5 font-semibold list-decimal list-inside">
                    <li>
                      Abre el enlace directo de Autocobro en <strong>Google Chrome</strong>.
                    </li>
                    <li>
                      Toca el menú <strong>⋮</strong> (arriba a la derecha) y elige{' '}
                      <strong>“Instalar aplicación”</strong> o{' '}
                      <strong>“Agregar a la pantalla principal”</strong>.
                    </li>
                    <li>
                      Abre el ícono <strong>Autocobro</strong> desde tu escritorio Android: se abrirá como app nativa <strong>sin barra de Chrome ni pestañas</strong>.
                    </li>
                  </ol>
                </div>
              )}

              {canFullscreen && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="w-full h-11 rounded-xl bg-slate-900 hover:bg-black text-white font-black text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {isFullscreen ? (
                    <>
                      <Minimize2 className="w-4 h-4" />
                      Salir de Pantalla Completa
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-4 h-4" />
                      Ocultar navegador ahora (Pantalla Completa)
                    </>
                  )}
                </button>
              )}

              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-950">
                💡 Consejo Android: activa <strong>Fijar aplicación (App Pinning)</strong> en Configuración → Seguridad para que los clientes no puedan salir del Autocobro.
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-orange-50 border-2 border-orange-200 space-y-2.5 text-sm text-amber-950">
                <div className="font-black text-base text-black">
                  Instalar App en iPad (sin barra de Safari):
                </div>
                <ol className="space-y-2 font-semibold">
                  <li className="flex items-start gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#D95D39] text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Abre el enlace directo de Autocobro en <strong>Safari</strong> en tu iPad
                      {!standalone ? ' (usa el botón de abajo).' : ' (ya estás aquí).'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#D95D39] text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="inline-flex items-center flex-wrap gap-1">
                      Toca el botón <strong>Compartir</strong>{' '}
                      <Share className="w-4 h-4 inline text-sky-700" /> en la parte superior de Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#D95D39] text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      Elige <strong>“Agregar a inicio”</strong> y toca <strong>“Agregar”</strong>.
                      Al abrir el ícono <strong>Autocobro</strong> en tu iPad se verá en pantalla completa sin Safari.
                    </span>
                  </li>
                </ol>
              </div>

              <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs font-bold text-sky-950">
                🔒 Consejo iPad: activa <strong>Acceso Guiado</strong> (Configuración → Accesibilidad → Acceso Guiado) y presiona 3 veces el botón lateral/inicio para bloquear el iPad solo en Autocobro.
              </div>
            </div>
          )}

          {/* Enlace directo del kiosko con sucursal y orientación */}
          <div className="p-3 rounded-2xl bg-[#FFFBF7] border border-amber-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-wide text-amber-950">
                Enlace directo del kiosko ({branch === 'zakia' ? 'Zakia' : 'El Refugio'} ·{' '}
                {orientationMode === 'vertical'
                  ? 'Vertical'
                  : orientationMode === 'horizontal'
                  ? 'Horizontal'
                  : 'Automática'}
                )
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={kioskUrl}
                className="flex-1 min-w-0 h-10 px-2.5 rounded-xl bg-white border border-amber-300 text-xs font-bold text-slate-800 select-all"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="h-10 px-3 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-xs font-black text-black inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-700" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    Copiar
                  </>
                )}
              </button>
            </div>
            {!standalone && (
              <button
                type="button"
                onClick={handleOpenKioskUrl}
                className="w-full h-10 rounded-xl bg-[#D95D39] hover:bg-[#C14D2A] text-white font-black text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                Abrir vista directa de Autocobro (para instalar desde aquí)
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

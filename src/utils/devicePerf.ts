import { useEffect, useState } from 'react';

export interface SmartPerfProfile {
  isWatch: boolean;
  isMobile: boolean;
  isLowEnd: boolean;
  targetFps: number;
  maxDpr: number;
  allowBlur: boolean;
  particleScale: number;
}

export function getSmartPerfProfile(): SmartPerfProfile {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isWatch: false,
      isMobile: false,
      isLowEnd: false,
      targetFps: 60,
      maxDpr: 2,
      allowBlur: true,
      particleScale: 1,
    };
  }

  const ua = String(navigator.userAgent || '');
  const w = Math.min(window.innerWidth || 1024, window.screen?.width || window.innerWidth || 1024);
  const h = Math.min(window.innerHeight || 768, window.screen?.height || window.innerHeight || 768);
  const maxDim = Math.max(w, h);
  const minDim = Math.min(w, h);

  const isWearUa = /\b(wear\s*os|android.*watch|pixel\s*watch|galaxy\s*watch|sm-r\d+|watchos)\b/i.test(ua);
  const isSmallAndroidChrome =
    /android/i.test(ua) && minDim <= 430 && maxDim <= 520;
  const isTinyViewport = (window.innerWidth || 1024) <= 360;
  const isWatch = isWearUa || isSmallAndroidChrome || isTinyViewport;

  const isMobileUa = /android|iphone|ipod|ipad|mobile|blackberry|opera mini|iemobile/i.test(ua);
  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const isMobile = isWatch || isMobileUa || (isCoarsePointer && (window.innerWidth || 1024) <= 900) || (window.innerWidth || 1024) <= 768;

  const navAny = navigator as Navigator & { deviceMemory?: number };
  const mem = typeof navAny.deviceMemory === 'number' ? navAny.deviceMemory : isMobile ? 3 : 4;
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : isMobile ? 4 : 4;
  const isLowEnd = isWatch || mem <= 2 || cores <= 2;

  return {
    isWatch,
    isMobile,
    isLowEnd,
    targetFps: isWatch ? 24 : isLowEnd ? 28 : isMobile ? 30 : 60,
    maxDpr: isWatch ? 1 : isLowEnd ? 1.15 : isMobile ? 1.2 : 2,
    allowBlur: !isWatch && !isLowEnd && !isMobile,
    particleScale: isWatch ? 0.42 : isLowEnd ? 0.55 : isMobile ? 0.65 : 1,
  };
}

export function useSmartPerfProfile(): SmartPerfProfile {
  const [profile, setProfile] = useState<SmartPerfProfile>(() => getSmartPerfProfile());

  useEffect(() => {
    const update = () => {
      const next = getSmartPerfProfile();
      setProfile((prev) =>
        prev.isWatch === next.isWatch &&
        prev.isMobile === next.isMobile &&
        prev.isLowEnd === next.isLowEnd &&
        prev.targetFps === next.targetFps &&
        prev.maxDpr === next.maxDpr &&
        prev.allowBlur === next.allowBlur
          ? prev
          : next
      );
    };
    window.addEventListener('resize', update, { passive: true });
    return () => window.removeEventListener('resize', update);
  }, []);

  return profile;
}

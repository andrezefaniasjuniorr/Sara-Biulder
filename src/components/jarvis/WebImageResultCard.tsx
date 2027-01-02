import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';

export interface WebImageCandidate {
  imageUrl: string;
  thumbnailUrl?: string;
  sourceUrl: string;
  title: string;
  sourceDomain?: string;
}

interface WebImageResultCardProps {
  images: WebImageCandidate[];
  notice?: string;
}

export const WebImageResultCard: React.FC<WebImageResultCardProps> = ({ images, notice }) => {
  const [index, setIndex] = useState(0);
  const [exhausted, setExhausted] = useState(false);

  if (!Array.isArray(images) || images.length === 0 || exhausted) {
    return null;
  }

  const current = images[Math.min(index, images.length - 1)];
  if (!current?.imageUrl) return null;

  const handleImageError = () => {
    if (index + 1 < images.length) {
      setIndex((prev) => prev + 1);
    } else {
      setExhausted(true);
    }
  };

  return (
    <div className="mt-2.5 rounded-2xl overflow-hidden bg-[#050D1E] border border-cyan-500/35 shadow-[0_6px_24px_rgba(0,0,0,0.35)]">
      <div className="relative bg-[#030712] flex items-center justify-center max-h-64 overflow-hidden">
        <img
          key={current.imageUrl}
          src={current.imageUrl}
          alt={current.title || 'Imagem da pesquisa'}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={handleImageError}
          className="w-full max-h-64 object-cover"
        />
      </div>
      <div className="px-3 py-2 flex items-center justify-between gap-2 bg-[#061126]/95 border-t border-cyan-500/20">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold text-white truncate">
            {current.title}
          </div>
          <div className="text-[9.5px] text-slate-400 truncate">
            {current.sourceDomain || 'Fonte web'}
            {notice ? ` · ${notice}` : ''}
          </div>
        </div>
        <a
          href={current.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 text-[10px] font-semibold hover:bg-cyan-500/30 transition"
        >
          <ExternalLink className="w-3 h-3" />
          <span>Ver fonte</span>
        </a>
      </div>
    </div>
  );
};

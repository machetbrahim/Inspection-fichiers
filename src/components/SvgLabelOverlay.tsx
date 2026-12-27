import React, { useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { SvgOverlayLabel } from '../types';

interface Props {
  imageUrl: string;
  alt: string;
  labels: SvgOverlayLabel[];
  showLabels?: boolean;
  className?: string;
}

export const SvgLabelOverlay: React.FC<Props> = ({
  imageUrl,
  alt,
  labels,
  showLabels = true,
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);

  return (
    <div className={`relative w-full overflow-hidden bg-white ${className}`}>
      {!imageUrl || imgError ? (
        <div className="w-full h-full min-h-[180px] flex flex-col items-center justify-center bg-[#F8F7F4] text-[#5C6675] p-6">
          <ImageIcon className="w-8 h-8 text-[#94A3B8] mb-2" />
          <p className="text-xs font-medium text-center">{alt || 'Educational illustration slot'}</p>
        </div>
      ) : (
        <img
          src={imageUrl}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-contain block"
        />
      )}

      {showLabels && labels.length > 0 && !imgError && imageUrl && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {labels.map((item) => (
            <g key={item.id}>
              <line
                x1={item.x}
                y1={item.y}
                x2={item.targetX}
                y2={item.targetY}
                stroke="#0F2B4C"
                strokeWidth="0.55"
                strokeDasharray="1.2,0.8"
              />
              <circle cx={item.targetX} cy={item.targetY} r="1.25" fill="#C87A14" stroke="#FFFFFF" strokeWidth="0.4" />
            </g>
          ))}
        </svg>
      )}

      {showLabels &&
        labels.length > 0 &&
        !imgError &&
        imageUrl &&
        labels.map((item) => (
          <div
            key={item.id}
            className="absolute -translate-x-1/2 -translate-y-1/2 bg-white/95 border border-[#0F2B4C]/30 text-[#0F2B4C] px-2 py-0.5 rounded text-[11px] font-semibold shadow-xs pointer-events-none whitespace-nowrap"
            style={{ left: `${item.x}%`, top: `${item.y}%` }}
          >
            {item.label}
          </div>
        ))}
    </div>
  );
};

import React from 'react';
import { ClassificationMeta, ConfidenceType, PriceClassificationType } from './tokens';

export const ValuationBadge: React.FC<{
  classification?: string | null;
  compact?: boolean;
}> = ({ classification, compact = false }) => {
  const key = (classification as PriceClassificationType) || 'InsufficientData';
  const meta = ClassificationMeta[key] || ClassificationMeta.InsufficientData;

  return (
    <span
      style={{
        backgroundColor: meta.badgeBg,
        color: meta.badgeText,
        borderColor: meta.ring,
      }}
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${
        compact ? 'px-2.5 py-0.5 text-xs' : 'px-3.5 py-1 text-xs'
      }`}
      title={meta.description}
    >
      <span
        className="w-1.5 h-1.5 rounded-full"
        style={{ backgroundColor: key === 'Moderate' ? '#D9F2E4' : meta.badgeText }}
      />
      {compact && key === 'InsufficientData' ? 'Insufficient Data' : meta.label}
    </span>
  );
};

export const ConfidenceBadge: React.FC<{ confidence?: string | null }> = ({ confidence }) => {
  const c = (confidence as ConfidenceType) || 'InsufficientData';
  const styles: Record<ConfidenceType, string> = {
    High: 'bg-[#E9F6EE] text-[#123D32] border-[#B7E4C7]',
    Medium: 'bg-amber-50 text-amber-800 border-amber-200',
    Low: 'bg-slate-100 text-slate-700 border-slate-300',
    InsufficientData: 'bg-slate-100 text-slate-500 border-slate-200',
  };

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-medium border ${styles[c] || styles.InsufficientData}`}>
      Confidence: {c === 'InsufficientData' ? 'N/A' : c}
    </span>
  );
};

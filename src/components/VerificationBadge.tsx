import { AlertCircle, Clock, ShieldCheck, UserCheck } from 'lucide-react';
import type { VerificationStatus } from '../types';

interface VerificationBadgeProps {
  status: VerificationStatus;
  compact?: boolean;
}

const BADGE_META: Record<
  VerificationStatus,
  {
    label: string;
    shortLabel: string;
    classes: string;
    Icon: typeof ShieldCheck;
  }
> = {
  verified: {
    label: 'Verified Voter',
    shortLabel: 'Verified',
    classes: 'bg-[#e7f4ee] text-[#006b40] border-[#b7dfcb]',
    Icon: ShieldCheck,
  },
  pending: {
    label: 'Pending Review',
    shortLabel: 'Pending',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    Icon: Clock,
  },
  rejected: {
    label: 'Rejected',
    shortLabel: 'Rejected',
    classes: 'bg-red-50 text-red-700 border-red-200',
    Icon: AlertCircle,
  },
  unverified: {
    label: 'Unverified',
    shortLabel: 'Unverified',
    classes: 'bg-slate-100 text-slate-700 border-slate-200',
    Icon: UserCheck,
  },
};

export function VerificationBadge({ status, compact = false }: VerificationBadgeProps) {
  const meta = BADGE_META[status] ?? BADGE_META.unverified;
  const Icon = meta.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 border rounded-lg font-medium whitespace-nowrap shrink-0 ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${meta.classes}`}
    >
      <Icon className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}

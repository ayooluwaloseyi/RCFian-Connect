import { AlertCircle, Clock, Lock, ShieldCheck, Upload, X } from 'lucide-react';
import type { VerificationStatus } from '../types';

interface VerificationGateModalProps {
  open: boolean;
  actionLabel: string;
  isSignedIn: boolean;
  status: VerificationStatus | null;
  rejectionReason?: string;
  onClose: () => void;
  onSignIn: () => void;
  onVerify: () => void;
  onGoToProfile: () => void;
}

export function VerificationGateModal({
  open,
  actionLabel,
  isSignedIn,
  status,
  rejectionReason,
  onClose,
  onSignIn,
  onVerify,
  onGoToProfile,
}: VerificationGateModalProps) {
  if (!open) return null;

  let icon = <Lock className="w-6 h-6" />;
  let iconClass = 'bg-[#e7f4ee] text-[#008751]';
  let title = 'Verified Voters Only';
  let description = `Only verified voters can ${actionLabel}. You can still read all news, discussions, and chat messages freely.`;
  let primaryLabel = 'Sign In or Join';
  let primaryAction = onSignIn;

  if (isSignedIn && status === 'unverified') {
    icon = <ShieldCheck className="w-6 h-6" />;
    title = 'Complete Voter Verification';
    description = `To ${actionLabel}, please upload your PVC or INEC slip for admin review. Reading remains open to all members.`;
    primaryLabel = 'Upload PVC Now';
    primaryAction = onVerify;
  } else if (isSignedIn && status === 'pending') {
    icon = <Clock className="w-6 h-6" />;
    iconClass = 'bg-amber-50 text-amber-800';
    title = 'Verification Pending Review';
    description = `Your PVC submission is currently in our review queue. Once approved as a Verified Voter, you can ${actionLabel}.`;
    primaryLabel = 'View Status on Profile';
    primaryAction = onGoToProfile;
  } else if (isSignedIn && status === 'rejected') {
    icon = <AlertCircle className="w-6 h-6" />;
    iconClass = 'bg-red-50 text-red-700';
    title = 'Verification Needs Attention';
    description = rejectionReason
      ? `Previous submission was rejected: "${rejectionReason}". Re-upload a clear PVC/INEC slip to unlock the ability to ${actionLabel}.`
      : `Your previous submission was rejected. Please re-upload a clear PVC/INEC slip to ${actionLabel}.`;
    primaryLabel = 'Re-upload PVC';
    primaryAction = onVerify;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gate-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#dfe6e2] p-6 pb-8 sm:pb-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mb-4 sm:hidden" />
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${iconClass}`}>
            {icon}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close prompt"
            className="min-w-[44px] min-h-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-xl text-[#52635a] hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <h2 id="gate-title" className="font-display text-xl font-bold text-[#111d17] mb-2">
          {title}
        </h2>
        <p className="text-sm text-[#52635a] leading-relaxed mb-6">{description}</p>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              primaryAction();
            }}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] transition-colors min-h-[46px] whitespace-nowrap"
          >
            {isSignedIn && (status === 'unverified' || status === 'rejected') && (
              <Upload className="w-4 h-4" />
            )}
            <span>{primaryLabel}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-3 rounded-xl border border-[#dfe6e2] text-sm font-medium text-[#111d17] hover:bg-slate-50 transition-colors min-h-[46px] whitespace-nowrap"
          >
            Keep Reading
          </button>
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { signOut, type User as FirebaseUser } from 'firebase/auth';
import {
  AlertCircle,
  Clock,
  Layers,
  LogOut,
  MapPin,
  Phone,
  ShieldCheck,
  Upload,
  UserCheck,
} from 'lucide-react';
import { ADMIN_EMAIL, getInitials, isAdminEmail } from '../lib/constants';
import { auth } from '../lib/firebase';
import type { DmPeer, UserPrivate } from '../types';
import { AdminBackendConsole } from './AdminBackendConsole';
import { AdminQueuePanel } from './AdminQueuePanel';
import { CivicSvgStudio } from './CivicSvgStudio';
import { ContactSyncCard } from './ContactSyncCard';
import { VerificationBadge } from './VerificationBadge';

interface ProfileTabProps {
  firebaseUser: FirebaseUser | null;
  profile: UserPrivate | null;
  isAdmin?: boolean;
  onOpenAuth: () => void;
  onOpenOnboarding: () => void;
  onOpenReupload: () => void;
  onStartDm: (peer: DmPeer) => void;
}

export function ProfileTab({
  firebaseUser,
  profile,
  isAdmin,
  onOpenAuth,
  onOpenOnboarding,
  onOpenReupload,
  onStartDm,
}: ProfileTabProps) {
  const [studioOpen, setStudioOpen] = useState(false);

  const showAdminQueue =
    Boolean(isAdmin) || isAdminEmail(firebaseUser?.email, firebaseUser?.emailVerified);

  if (!firebaseUser) {
    return (
      <div className="max-w-xl mx-auto space-y-5">
        <div className="bg-white border border-[#dfe6e2] rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-20 h-20 rounded-full overflow-hidden bg-white ring-1 ring-[#dfe6e2] shadow-sm flex items-center justify-center mx-auto">
            <img
              src="/assets/aistudio/Gemini_Generated_Image_3782a1358fe067f7_93494c0b.jpeg"
              alt="RCFian Connect app icon"
              className="w-full h-full object-cover scale-[1.04]"
            />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#111d17]">
            Your RCFian Connect Profile
          </h1>
          <p className="text-sm text-[#52635a] max-w-sm mx-auto leading-relaxed">
            Sign in or complete our 2-step voter onboarding to unlock forum discussions, upvotes, replies, and real-time chat.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[48px] px-6 rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] transition-colors"
          >
            Sign In or Join
          </button>
        </div>

        <button
          type="button"
          onClick={() => setStudioOpen(true)}
          className="w-full bg-white border border-[#dfe6e2] rounded-2xl p-5 flex items-center justify-between gap-4 hover:border-[#008751]/50 transition-colors text-left"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#e7f4ee] text-[#008751] flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <p className="font-display text-sm font-bold text-[#111d17]">Graphics Studio</p>
              <p className="text-xs text-[#52635a]">
                Customize layered town hall flyers, guides, and badges.
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-[#008751] whitespace-nowrap">Open</span>
        </button>

        <CivicSvgStudio open={studioOpen} onClose={() => setStudioOpen(false)} />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto space-y-5">
        <div className="bg-white border border-[#dfe6e2] rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#e7f4ee] text-[#008751] flex items-center justify-center mx-auto">
            <UserCheck className="w-7 h-7" />
          </div>
          <h1 className="font-display text-xl font-bold text-[#111d17]">
            Finish Your Onboarding
          </h1>
          <p className="text-sm text-[#52635a] leading-relaxed">
            Connected as <span className="font-semibold text-[#111d17]">{firebaseUser.email}</span>. Add your state, LGA, and normalized <span className="font-mono-data">+234</span> phone number to continue.
          </p>
          <button
            type="button"
            onClick={onOpenOnboarding}
            className="min-h-[48px] px-6 rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] transition-colors"
          >
            Complete 2-Step Profile
          </button>
        </div>

        {showAdminQueue && (
          <>
            <AdminQueuePanel adminEmail={firebaseUser.email || ADMIN_EMAIL} />
            <AdminBackendConsole
              adminEmail={firebaseUser.email || ADMIN_EMAIL}
              currentUid={firebaseUser.uid}
            />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="bg-white border border-[#dfe6e2] rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-[#008751] text-white font-display text-lg font-bold flex items-center justify-center shrink-0">
              {getInitials(profile.fullName)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[#111d17] truncate">
                  {profile.fullName}
                </h1>
                <VerificationBadge status={profile.verificationStatus} />
              </div>
              <p className="text-xs text-[#52635a] mt-1 truncate">{profile.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => signOut(auth)}
            className="min-h-[42px] px-4 rounded-xl border border-[#dfe6e2] text-xs font-semibold text-[#52635a] hover:text-[#111d17] hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#eef2f0] text-sm">
          <div className="flex items-center gap-2.5 text-[#35463e]">
            <MapPin className="w-4 h-4 text-[#008751] shrink-0" />
            <span>
              {profile.state} · {profile.lga}
            </span>
          </div>
          <div className="flex items-center gap-2.5 text-[#35463e] font-mono-data text-xs">
            <Phone className="w-4 h-4 text-[#008751] shrink-0" />
            <span>{profile.phone}</span>
          </div>
          <div className="flex items-center gap-2.5 text-[#35463e] font-mono-data text-xs">
            <ShieldCheck className="w-4 h-4 text-[#008751] shrink-0" />
            <span>{profile.vin ? `VIN: ${profile.vin}` : 'VIN not provided'}</span>
          </div>
        </div>
      </div>

      {/* Red Rejection Alert + Re-upload PVC */}
      {profile.verificationStatus === 'rejected' && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-red-900">
                PVC Verification Rejected
              </h2>
              <p className="text-sm text-red-800 mt-1 leading-relaxed">
                {profile.rejectionReason ||
                  'Your uploaded PVC or INEC slip could not be verified. Please upload a clearer photo.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenReupload}
            className="min-h-[46px] px-5 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>Re-upload PVC</span>
          </button>
        </div>
      )}

      {/* Unverified Upload Prompt */}
      {profile.verificationStatus === 'unverified' && (
        <div className="bg-[#e7f4ee] border border-[#b7dfcb] rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#0b3d28]">
              Unlock full participation
            </h2>
            <p className="text-sm text-[#1e573e] mt-1 leading-relaxed">
              Upload your PVC or INEC slip (with optional 19-char VIN) to earn Verified Voter status and post in the Forum and Chat.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenReupload}
            className="min-h-[46px] px-5 rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>Upload PVC</span>
          </button>
        </div>
      )}

      {/* Pending Status Note */}
      {profile.verificationStatus === 'pending' && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex items-start gap-3.5">
          <Clock className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-base font-bold text-amber-950">
              Pending Admin Review
            </h2>
            <p className="text-sm text-amber-900 mt-1 leading-relaxed">
              Your private PVC photo has been received. You can continue reading all news, forum posts, and chat rooms while an administrator reviews your details.
            </p>
          </div>
        </div>
      )}

      {/* Contact Sync & Phone Discovery Control */}
      <ContactSyncCard profile={profile} onStartDm={onStartDm} />

      {/* Graphics Studio Launcher */}
      <button
        type="button"
        onClick={() => setStudioOpen(true)}
        className="w-full bg-white border border-[#dfe6e2] rounded-2xl p-5 flex items-center justify-between gap-4 hover:border-[#008751]/50 transition-colors text-left"
      >
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#e7f4ee] text-[#008751] flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <p className="font-display text-sm font-bold text-[#111d17]">Graphics Studio</p>
            <p className="text-xs text-[#52635a]">
              Create editable-layer SVG town hall flyers, voter drive posters, and member cards.
            </p>
          </div>
        </div>
        <span className="text-xs font-semibold text-[#008751] whitespace-nowrap">Launch</span>
      </button>

      {/* Admin Verification Queue & Backend Console — STRICTLY visible only for [ADMIN_EMAIL] */}
      {showAdminQueue && (
        <>
          <AdminQueuePanel adminEmail={firebaseUser.email || ADMIN_EMAIL} />
          <AdminBackendConsole
            adminEmail={firebaseUser.email || ADMIN_EMAIL}
            currentUid={firebaseUser.uid}
          />
        </>
      )}

      <CivicSvgStudio
        open={studioOpen}
        defaultState={profile.state}
        onClose={() => setStudioOpen(false)}
      />
    </div>
  );
}

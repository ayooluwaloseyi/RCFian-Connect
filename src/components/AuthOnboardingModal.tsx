import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileImage,
  Loader2,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { NIGERIAN_STATES, STATE_LGAS } from '../data/nigeriaLocations';
import {
  ALLOWED_PVC_MIME_TYPES,
  MAX_PVC_FILE_BYTES,
  formatVinInput,
  isValidNigerianPhone,
  isValidVin,
  normalizeNigerianPhone,
} from '../lib/constants';
import { OperationType, auth, db, googleProvider, handleFirestoreError, storage } from '../lib/firebase';
import { hashNormalizedPhone } from '../lib/phoneHash';
import type { UserPrivate } from '../types';

export type AuthModalMode = 'auth' | 'onboarding' | 'reupload';

interface AuthOnboardingModalProps {
  open: boolean;
  initialMode: AuthModalMode;
  firebaseUser: FirebaseUser | null;
  existingProfile: UserPrivate | null;
  onClose: () => void;
  onCompleted: () => void;
}

export function AuthOnboardingModal({
  open,
  initialMode,
  firebaseUser,
  existingProfile,
  onClose,
  onCompleted,
}: AuthOnboardingModalProps) {
  const [authTab, setAuthTab] = useState<'signup' | 'signin'>('signup');
  const [step, setStep] = useState<'auth' | 1 | 2>('auth');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [stateName, setStateName] = useState('Lagos');
  const [lga, setLga] = useState('Ikeja');
  const [customLga, setCustomLga] = useState('');
  const [useCustomLga, setUseCustomLga] = useState(false);

  const [vin, setVin] = useState('');
  const [pvcFile, setPvcFile] = useState<File | null>(null);
  const [pvcPreview, setPvcPreview] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const lgaOptions = useMemo(() => STATE_LGAS[stateName] || [], [stateName]);
  const normalizedPhone = useMemo(() => normalizeNigerianPhone(phoneInput), [phoneInput]);
  const phoneIsValid = phoneInput.trim().length > 0 && isValidNigerianPhone(phoneInput);

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setInfoMsg('');
    setPvcFile(null);
    setPvcPreview('');
    setPassword('');

    if (initialMode === 'reupload') {
      setStep(2);
      setVin(existingProfile?.vin || '');
      return;
    }

    if (initialMode === 'onboarding' || (firebaseUser && !existingProfile)) {
      setStep(1);
      setFullName(firebaseUser?.displayName || existingProfile?.fullName || '');
      setEmail(firebaseUser?.email || existingProfile?.email || '');
      return;
    }

    setStep('auth');
    setAuthTab('signup');
  }, [open, initialMode, firebaseUser, existingProfile]);

  useEffect(() => {
    if (lgaOptions.length > 0 && !lgaOptions.includes(lga) && !useCustomLga) {
      setLga(lgaOptions[0]);
    }
  }, [lgaOptions, lga, useCustomLga]);

  useEffect(() => {
    return () => {
      if (pvcPreview) URL.revokeObjectURL(pvcPreview);
    };
  }, [pvcPreview]);

  if (!open) return null;

  const effectiveLga = useCustomLga ? customLga.trim() : lga.trim();

  async function handleGoogleAuth() {
    setErrorMsg('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        setFullName(result.user.displayName || '');
        setEmail(result.user.email || '');
        setStep(1);
        setInfoMsg('Google account connected. Please complete your profile details.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message.replace(/^Firebase:\s*/i, '') : 'Google sign-in failed.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEmailSignIn(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (!email.trim() || !password) {
      setErrorMsg('Enter both your email address and password.');
      return;
    }
    setSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      onCompleted();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to sign in.';
      if (message.includes('operation-not-allowed')) {
        setErrorMsg(
          'Email/Password sign-in is not yet enabled in Firebase Console. Use Continue with Google, or enable Email/Password under Authentication → Sign-in method.'
        );
      } else {
        setErrorMsg(message.replace(/^Firebase:\s*/i, ''));
      }
    } finally {
      setSubmitting(false);
    }
  }

  function validateStep1(): boolean {
    if (fullName.trim().length < 2) {
      setErrorMsg('Enter your full name (at least 2 characters).');
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMsg('Enter a valid email address.');
      return false;
    }
    if (!firebaseUser && password.length < 6) {
      setErrorMsg('Create a password with at least 6 characters.');
      return false;
    }
    if (!isValidNigerianPhone(phoneInput)) {
      setErrorMsg('Enter a valid Nigerian phone number (e.g. 0803 123 4567 or +2348031234567).');
      return false;
    }
    if (!stateName) {
      setErrorMsg('Select your Nigerian state or FCT.');
      return false;
    }
    if (effectiveLga.length < 2) {
      setErrorMsg('Select or enter your Local Government Area (LGA).');
      return false;
    }
    setErrorMsg('');
    return true;
  }

  function handleNextFromStep1(e: React.FormEvent) {
    e.preventDefault();
    if (!validateStep1()) return;
    setStep(2);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setErrorMsg('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_PVC_MIME_TYPES.includes(file.type)) {
      setErrorMsg('Please select a JPEG, PNG, or WebP photo of your PVC or INEC slip.');
      return;
    }
    if (file.size > MAX_PVC_FILE_BYTES) {
      setErrorMsg('Image must be 5 MB or smaller.');
      return;
    }
    if (pvcPreview) URL.revokeObjectURL(pvcPreview);
    setPvcFile(file);
    setPvcPreview(URL.createObjectURL(file));
  }

  async function finalizeSubmission(skipUpload: boolean) {
    setErrorMsg('');
    setInfoMsg('');

    const cleanVin = formatVinInput(vin);
    if (cleanVin && !isValidVin(cleanVin)) {
      setErrorMsg('VIN must be exactly 19 alphanumeric characters (or leave it blank).');
      return;
    }
    if (!skipUpload && !pvcFile) {
      setErrorMsg('Select a PVC/INEC slip photo or choose "Skip for Now".');
      return;
    }

    setSubmitting(true);
    try {
      let activeUser = firebaseUser || auth.currentUser;

      // If creating a new account with email/password during Step 1 -> 2
      if (!activeUser && initialMode !== 'reupload') {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        activeUser = cred.user;
        await updateProfile(activeUser, { displayName: fullName.trim() });
      }

      if (!activeUser) {
        setErrorMsg('Please sign in first to submit verification.');
        setSubmitting(false);
        return;
      }

      const uid = activeUser.uid;
      let pvcStoragePath = '';
      let pvcUrl = '';

      if (!skipUpload && pvcFile) {
        const safeName = pvcFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
        pvcStoragePath = `pvc_uploads/${uid}/${Date.now()}_${safeName}`;
        const storageRef = ref(storage, pvcStoragePath);
        try {
          await uploadBytes(storageRef, pvcFile, {
            contentType: pvcFile.type,
            customMetadata: { ownerUid: uid },
          });
          pvcUrl = await getDownloadURL(storageRef);
        } catch (storageErr) {
          const msg = storageErr instanceof Error ? storageErr.message : 'Storage upload failed.';
          setErrorMsg(
            `Could not upload to Firebase Storage (${pvcStoragePath}): ${msg}. Ensure Firebase Storage is enabled and storage.rules are deployed, or click "Skip for Now" to finish account creation.`
          );
          setSubmitting(false);
          return;
        }
      }

      const nextStatus = skipUpload ? 'unverified' : 'pending';
      const batch = writeBatch(db);
      const userDocRef = doc(db, 'users', uid);
      const publicDocRef = doc(db, 'publicProfiles', uid);

      if (initialMode === 'reupload' && existingProfile) {
        const updatePayload: Record<string, unknown> = {
          vin: cleanVin,
          verificationStatus: 'pending',
          rejectionReason: '',
          updatedAt: serverTimestamp(),
        };
        if (pvcStoragePath) {
          updatePayload.pvcStoragePath = pvcStoragePath;
          updatePayload.pvcUrl = pvcUrl;
        }
        batch.update(userDocRef, updatePayload);
        batch.update(publicDocRef, {
          displayName: existingProfile.fullName,
          state: existingProfile.state,
          lga: existingProfile.lga,
          verificationStatus: 'pending',
          updatedAt: serverTimestamp(),
        });
        const existingNormalized = normalizeNigerianPhone(existingProfile.phone);
        if (isValidNigerianPhone(existingNormalized)) {
          const phoneHash = await hashNormalizedPhone(existingNormalized);
          batch.set(doc(db, 'contact_hashes', phoneHash), {
            uid,
            displayName: existingProfile.fullName.slice(0, 120),
            state: existingProfile.state.slice(0, 40),
            verificationStatus: 'pending',
          });
        }
      } else {
        const userPayload: Record<string, unknown> = {
          uid,
          fullName: fullName.trim(),
          email: (activeUser.email || email).trim(),
          phone: normalizedPhone,
          state: stateName,
          lga: effectiveLga,
          vin: cleanVin,
          verificationStatus: nextStatus,
          rejectionReason: '',
          role: 'member',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (pvcStoragePath) {
          userPayload.pvcStoragePath = pvcStoragePath;
          userPayload.pvcUrl = pvcUrl;
        }
        batch.set(userDocRef, userPayload);
        batch.set(publicDocRef, {
          uid,
          displayName: fullName.trim(),
          state: stateName,
          lga: effectiveLga,
          verificationStatus: nextStatus,
          updatedAt: serverTimestamp(),
        });
        const phoneHash = await hashNormalizedPhone(normalizedPhone);
        batch.set(doc(db, 'contact_hashes', phoneHash), {
          uid,
          displayName: fullName.trim(),
          state: stateName,
          verificationStatus: nextStatus,
        });
      }

      try {
        await batch.commit();
      } catch (dbErr) {
        throw handleFirestoreError(dbErr, OperationType.WRITE, `users/${uid}`);
      }

      onCompleted();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save profile.';
      if (msg.includes('operation-not-allowed')) {
        setErrorMsg(
          'Email/Password sign-up is not yet enabled in Firebase Console. Click back and use Continue with Google instead.'
        );
      } else {
        setErrorMsg(msg.replace(/^Firebase:\s*/i, ''));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-2xl border border-[#dfe6e2] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-md border-b border-[#dfe6e2] px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="font-display text-lg font-bold text-[#111d17]">
              {step === 'auth'
                ? authTab === 'signup'
                  ? 'Join RCFian Connect'
                  : 'Welcome Back'
                : initialMode === 'reupload'
                ? 'Re-upload PVC / INEC Slip'
                : step === 1
                ? 'Step 1 of 2 · Identity & Location'
                : 'Step 2 of 2 · Voter Verification'}
            </h2>
            {step !== 'auth' && initialMode !== 'reupload' && (
              <div className="flex items-center gap-1.5 mt-1.5">
                <div className={`h-1.5 w-14 rounded-full ${step === 1 || step === 2 ? 'bg-[#008751]' : 'bg-slate-200'}`} />
                <div className={`h-1.5 w-14 rounded-full ${step === 2 ? 'bg-[#008751]' : 'bg-slate-200'}`} />
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#52635a] hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#e7f4ee] border border-[#b7dfcb] text-[#005a36] text-xs leading-relaxed">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {step === 'auth' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 p-1 bg-[#eef2f0] rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('signup');
                    setErrorMsg('');
                  }}
                  className={`min-h-[40px] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    authTab === 'signup' ? 'bg-white text-[#111d17] shadow-xs' : 'text-[#52635a]'
                  }`}
                >
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('signin');
                    setErrorMsg('');
                  }}
                  className={`min-h-[40px] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    authTab === 'signin' ? 'bg-white text-[#111d17] shadow-xs' : 'text-[#52635a]'
                  }`}
                >
                  Sign In
                </button>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleAuth}
                className="w-full min-h-[48px] flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] disabled:opacity-60 transition-colors"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>Continue with Google</span>
              </button>

              <div className="relative flex items-center py-1">
                <div className="grow border-t border-[#dfe6e2]" />
                <span className="px-3 text-xs text-[#52635a]">or use email</span>
                <div className="grow border-t border-[#dfe6e2]" />
              </div>

              {authTab === 'signup' ? (
                <div className="space-y-3">
                  <p className="text-xs text-[#52635a] leading-relaxed">
                    Start the 2-step signup with your Nigerian state, LGA, normalized <span className="font-mono-data">+234</span> phone, and optional PVC upload.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setStep(1);
                    }}
                    className="w-full min-h-[46px] flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-[#dfe6e2] text-[#111d17] text-sm font-semibold hover:bg-slate-50 transition-colors"
                  >
                    <span>Start 2-Step Sign Up</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <form onSubmit={handleEmailSignIn} className="space-y-4">
                  <div>
                    <label htmlFor="signin-email" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                      Email Address
                    </label>
                    <input
                      id="signin-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="signin-password" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                      Password
                    </label>
                    <input
                      id="signin-password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[46px] flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-[#dfe6e2] bg-white text-[#111d17] text-sm font-semibold hover:bg-slate-50 disabled:opacity-60 transition-colors"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Sign In with Email</span>
                  </button>
                </form>
              )}
            </div>
          )}

          {step === 1 && (
            <form onSubmit={handleNextFromStep1} className="space-y-4">
              <div>
                <label htmlFor="signup-name" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                  Full Name (as on PVC / ID)
                </label>
                <input
                  id="signup-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Adebayo Okonkwo"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="signup-email" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                  Email Address
                </label>
                <input
                  id="signup-email"
                  type="email"
                  required
                  readOnly={Boolean(firebaseUser?.email)}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="adebayo@example.com"
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none ${
                    firebaseUser?.email ? 'bg-slate-50 text-[#52635a]' : 'bg-white'
                  }`}
                />
              </div>

              {!firebaseUser && (
                <div>
                  <label htmlFor="signup-password" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                    Password
                  </label>
                  <input
                    id="signup-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label htmlFor="signup-phone" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                  Nigerian Phone Number
                </label>
                <input
                  id="signup-phone"
                  type="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="0803 123 4567"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm font-mono-data focus:border-[#008751] focus:outline-none"
                />
                <p className={`mt-1.5 text-xs ${phoneInput ? (phoneIsValid ? 'text-[#006b40]' : 'text-amber-800') : 'text-[#52635a]'}`}>
                  {phoneInput
                    ? phoneIsValid
                      ? `Normalized: ${normalizedPhone}`
                      : 'Use 11-digit local (0803...) or +234XXXXXXXXXX format.'
                    : 'Automatically normalized to +234 format.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="signup-state" className="block text-xs font-semibold text-[#111d17] mb-1.5">
                    State / FCT (36 + FCT)
                  </label>
                  <select
                    id="signup-state"
                    value={stateName}
                    onChange={(e) => {
                      setStateName(e.target.value);
                      setUseCustomLga(false);
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#dfe6e2] bg-white text-sm focus:border-[#008751] focus:outline-none"
                  >
                    {NIGERIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="signup-lga" className="text-xs font-semibold text-[#111d17]">
                      LGA
                    </label>
                    <button
                      type="button"
                      onClick={() => setUseCustomLga((v) => !v)}
                      className="text-[11px] font-medium text-[#008751] hover:underline"
                    >
                      {useCustomLga ? 'Use list' : 'Type manually'}
                    </button>
                  </div>
                  {useCustomLga ? (
                    <input
                      id="signup-lga"
                      type="text"
                      required
                      value={customLga}
                      onChange={(e) => setCustomLga(e.target.value)}
                      placeholder="Enter LGA name"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm focus:border-[#008751] focus:outline-none"
                    />
                  ) : (
                    <select
                      id="signup-lga"
                      value={lga}
                      onChange={(e) => setLga(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-[#dfe6e2] bg-white text-sm focus:border-[#008751] focus:outline-none"
                    >
                      {lgaOptions.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div className="pt-2 flex items-center gap-3">
                {!firebaseUser && (
                  <button
                    type="button"
                    onClick={() => setStep('auth')}
                    className="min-h-[46px] px-4 rounded-xl border border-[#dfe6e2] text-sm font-medium text-[#111d17] hover:bg-slate-50 inline-flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                )}
                <button
                  type="submit"
                  className="flex-1 min-h-[46px] px-5 rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Continue to Verification</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="text-xs text-[#52635a] leading-relaxed">
                Upload a clear photo of your Permanent Voter’s Card (PVC) or INEC registration slip to unlock posting, upvoting, commenting, and chat. Files are stored privately under{' '}
                <span className="font-mono-data text-[#111d17]">pvc_uploads/{'{uid}'}/</span>.
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="signup-vin" className="text-xs font-semibold text-[#111d17]">
                    19-Character VIN (Optional)
                  </label>
                  <span className="text-xs font-mono-data text-[#52635a]">{vin.length} / 19</span>
                </div>
                <input
                  id="signup-vin"
                  type="text"
                  maxLength={19}
                  value={vin}
                  onChange={(e) => setVin(formatVinInput(e.target.value))}
                  placeholder="90F5B12345678901234"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#dfe6e2] text-sm font-mono-data tracking-wider uppercase focus:border-[#008751] focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#111d17] mb-1.5">
                  PVC / INEC Slip Photo
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                {pvcPreview ? (
                  <div className="border border-[#dfe6e2] rounded-2xl overflow-hidden bg-[#f6f8f7]">
                    <img
                      src={pvcPreview}
                      alt="PVC slip preview"
                      className="w-full max-h-56 object-contain bg-slate-900/5"
                    />
                    <div className="px-4 py-3 bg-white border-t border-[#dfe6e2] flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileImage className="w-4 h-4 text-[#008751] shrink-0" />
                        <span className="text-xs font-medium text-[#111d17] truncate">
                          {pvcFile?.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-xs font-semibold text-[#008751] hover:underline whitespace-nowrap shrink-0"
                      >
                        Change
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[144px] border-2 border-dashed border-[#c4d3cb] rounded-2xl bg-[#f6f8f7] hover:bg-[#eef4f1] hover:border-[#008751] transition-colors flex flex-col items-center justify-center p-5 text-center"
                  >
                    <div className="w-11 h-11 rounded-full bg-[#e7f4ee] text-[#008751] flex items-center justify-center mb-2.5">
                      <Upload className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-semibold text-[#111d17]">Tap to upload PVC or INEC slip</p>
                    <p className="text-xs text-[#52635a] mt-1">JPEG, PNG, or WebP · Max 5 MB</p>
                  </button>
                )}
              </div>

              <div className="pt-2 space-y-2.5">
                <button
                  type="button"
                  disabled={submitting || !pvcFile}
                  onClick={() => finalizeSubmission(false)}
                  className="w-full min-h-[48px] px-5 rounded-xl bg-[#008751] text-white text-sm font-semibold hover:bg-[#006b40] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  <span>Submit for Verification</span>
                </button>

                <div className="flex items-center gap-2.5">
                  {initialMode !== 'reupload' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setStep(1)}
                      className="min-h-[44px] px-4 rounded-xl border border-[#dfe6e2] text-sm font-medium text-[#111d17] hover:bg-slate-50 inline-flex items-center gap-1.5"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </button>
                  )}
                  {initialMode !== 'reupload' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => finalizeSubmission(true)}
                      className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#dfe6e2] text-sm font-semibold text-[#52635a] hover:bg-slate-50 hover:text-[#111d17] transition-colors"
                    >
                      Skip for Now
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

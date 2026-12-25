import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  Loader2,
  MessageCircle,
  MessagesSquare,
  Newspaper,
  User,
} from 'lucide-react';
import { AuthOnboardingModal, type AuthModalMode } from './components/AuthOnboardingModal';
import { ChatTab } from './components/ChatTab';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ForumTab } from './components/ForumTab';
import { NewsTab } from './components/NewsTab';
import { ProfileTab } from './components/ProfileTab';
import { VerificationGateModal } from './components/VerificationGateModal';
import { isAdminEmail } from './lib/constants';
import { OperationType, auth, db, handleFirestoreError, testConnection } from './lib/firebase';
import type { AppTab, DmPeer, UserPrivate, VerificationStatus } from './types';

const NAV_ITEMS: { id: AppTab; label: string; Icon: typeof Newspaper }[] = [
  { id: 'news', label: 'News', Icon: Newspaper },
  { id: 'forum', label: 'Forum', Icon: MessagesSquare },
  { id: 'chat', label: 'Chat', Icon: MessageCircle },
  { id: 'profile', label: 'Profile', Icon: User },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('news');
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserPrivate | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('auth');
  const [gateAction, setGateAction] = useState<string | null>(null);
  const [pendingDmPeer, setPendingDmPeer] = useState<DmPeer | null>(null);
  const [isDelegatedAdmin, setIsDelegatedAdmin] = useState(false);
  const [announcementBanner, setAnnouncementBanner] = useState('');

  useEffect(() => {
    testConnection().catch(() => {});
    fetch('/api/public/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.announcementBanner === 'string') {
          setAnnouncementBanner(data.announcementBanner);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setIsDelegatedAdmin(false);
        setProfileLoaded(true);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser || !firebaseUser.emailVerified) {
      setIsDelegatedAdmin(false);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'admins', firebaseUser.uid),
      (snap) => {
        const data = snap.data();
        setIsDelegatedAdmin(
          snap.exists() &&
            (data?.role === 'admin' || data?.role === 'moderator' || data?.role === 'super_admin'),
        );
      },
      () => {
        setIsDelegatedAdmin(false);
      },
    );
    return unsub;
  }, [authReady, firebaseUser]);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    setProfileLoaded(false);
    const userRef = doc(db, 'users', firebaseUser.uid);
    const unsub = onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setProfile({
            uid: snap.id,
            fullName: String(data.fullName || ''),
            email: String(data.email || ''),
            phone: String(data.phone || ''),
            state: String(data.state || ''),
            lga: String(data.lga || ''),
            vin: data.vin ? String(data.vin) : undefined,
            pvcStoragePath: data.pvcStoragePath ? String(data.pvcStoragePath) : undefined,
            pvcUrl: data.pvcUrl ? String(data.pvcUrl) : undefined,
            verificationStatus: (data.verificationStatus || 'unverified') as VerificationStatus,
            rejectionReason: data.rejectionReason ? String(data.rejectionReason) : undefined,
            role: data.role === 'admin' ? 'admin' : 'member',
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            reviewedAt: data.reviewedAt,
            reviewedBy: data.reviewedBy ? String(data.reviewedBy) : undefined,
          });
        } else {
          setProfile(null);
        }
        setProfileLoaded(true);
      },
      (err) => {
        setProfileLoaded(true);
        handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`);
      }
    );
    return unsub;
  }, [authReady, firebaseUser]);

  const isVerified = profile?.verificationStatus === 'verified';
  const isSuperAdmin = isAdminEmail(firebaseUser?.email, firebaseUser?.emailVerified);
  const isAnyAdmin = isSuperAdmin || isDelegatedAdmin;

  function openAuth(mode: AuthModalMode) {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#f6f8f7] text-[#111d17] flex flex-col">
        {/* Clean 3-zone Top Bar Contract */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-[#dfe6e2]">
          <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
            <button
              type="button"
              onClick={() => setActiveTab('news')}
              className="font-display text-lg font-extrabold tracking-tight text-[#008751] whitespace-nowrap shrink-0 flex items-center gap-2.5"
            >
              <span className="w-9 h-9 rounded-full overflow-hidden bg-white ring-1 ring-[#dfe6e2] shrink-0 flex items-center justify-center">
                <img
                  src="/assets/aistudio/Gemini_Generated_Image_3782a1358fe067f7_93494c0b.jpeg"
                  alt="RCFian Connect app icon"
                  className="w-full h-full object-cover scale-[1.04]"
                />
              </span>
              <span>RCFian Connect</span>
            </button>

            <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
              {NAV_ITEMS.map(({ id, label }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    className={`h-14 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-[#008751] text-[#008751]'
                        : 'border-transparent text-[#52635a] hover:text-[#111d17]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </nav>

            <div className="shrink-0">
              {firebaseUser ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('profile')}
                  className="min-h-[38px] px-4 rounded-xl bg-[#e7f4ee] text-[#006b40] text-xs font-semibold hover:bg-[#d5ece1] transition-colors whitespace-nowrap shrink-0"
                >
                  {profile?.fullName?.split(' ')[0] || 'Account'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuth('auth')}
                  className="min-h-[38px] px-4 rounded-xl bg-[#008751] text-white text-xs font-semibold hover:bg-[#006b40] transition-colors whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12">
          {announcementBanner && (
            <div className="mb-5 px-4 py-3 rounded-xl bg-[#e7f4ee] border border-[#b7dfcb] text-xs font-semibold text-[#0b3d28]">
              {announcementBanner}
            </div>
          )}
          {!authReady || (firebaseUser && !profileLoaded) ? (
            <div className="py-24 flex flex-col items-center justify-center gap-4 text-[#52635a]">
              <span className="w-16 h-16 rounded-full overflow-hidden bg-white ring-1 ring-[#dfe6e2] shadow-sm flex items-center justify-center">
                <img
                  src="/assets/aistudio/Gemini_Generated_Image_3782a1358fe067f7_93494c0b.jpeg"
                  alt="RCFian Connect"
                  className="w-full h-full object-cover scale-[1.04]"
                />
              </span>
              <div className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#008751]" />
                <span className="text-sm font-medium">Loading RCFian Connect...</span>
              </div>
            </div>
          ) : activeTab === 'news' ? (
            <NewsTab isAdmin={isAnyAdmin} />
          ) : activeTab === 'forum' ? (
            <ForumTab
              profile={profile}
              isVerified={isVerified}
              isAdmin={isAnyAdmin}
              onRequireVerify={(actionLabel) => setGateAction(actionLabel)}
            />
          ) : activeTab === 'chat' ? (
            <ChatTab
              currentUid={firebaseUser?.uid ?? null}
              profile={profile}
              isVerified={isVerified}
              isAdmin={isAnyAdmin}
              onRequireVerify={(actionLabel) => setGateAction(actionLabel)}
              initialDmPeer={pendingDmPeer}
              onClearInitialDmPeer={() => setPendingDmPeer(null)}
            />
          ) : (
            <ProfileTab
              firebaseUser={firebaseUser}
              profile={profile}
              isAdmin={isAnyAdmin}
              onOpenAuth={() => openAuth('auth')}
              onOpenOnboarding={() => openAuth('onboarding')}
              onOpenReupload={() => openAuth('reupload')}
              onStartDm={(peer) => {
                setPendingDmPeer(peer);
                setActiveTab('chat');
              }}
            />
          )}
        </main>

        {/* Mobile 4-tab Bottom Navigation Bar */}
        <nav
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#dfe6e2] pb-safe"
          aria-label="Bottom navigation"
        >
          <div className="grid grid-cols-4 h-16 items-center">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                    active ? 'text-[#008751]' : 'text-[#52635a]'
                  }`}
                >
                  <Icon className={`w-[22px] h-[22px] ${active ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                  <span className={`text-[10px] leading-none tracking-tight ${active ? 'font-bold' : 'font-medium'}`}>
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        <AuthOnboardingModal
          open={authModalOpen}
          initialMode={authModalMode}
          firebaseUser={firebaseUser}
          existingProfile={profile}
          onClose={() => setAuthModalOpen(false)}
          onCompleted={() => {
            setAuthModalOpen(false);
            setActiveTab('profile');
          }}
        />

        <VerificationGateModal
          open={Boolean(gateAction)}
          actionLabel={gateAction || 'participate'}
          isSignedIn={Boolean(firebaseUser)}
          status={profile?.verificationStatus ?? null}
          rejectionReason={profile?.rejectionReason}
          onClose={() => setGateAction(null)}
          onSignIn={() => openAuth('auth')}
          onVerify={() => {
            if (!profile) openAuth('onboarding');
            else openAuth('reupload');
          }}
          onGoToProfile={() => setActiveTab('profile')}
        />
      </div>
    </ErrorBoundary>
  );
}

import { Feedback } from '@/components/molecules';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { acceptInvite, getHouseholds, lookupInvite } from './api';
import AccountPage from './components/AccountPage';
import AuthScreen from './components/AuthScreen';
import ErrorAlert from './components/ErrorAlert';
import HouseholdSetup from './components/HouseholdSetup';
import LoadingSpinner from './components/LoadingSpinner';
import { supabase, supabaseConfigured } from './supabase';

const HOUSEHOLD_KEY = 'wattsplit.household';
const App = lazy(() => import('./App'));
const expiredInvite = (err) => [404, 410].includes(err.status);

function readStoredHousehold() {
  try {
    return localStorage.getItem(HOUSEHOLD_KEY);
  } catch {
    return null;
  }
}

function storeHousehold(id) {
  try {
    localStorage.setItem(HOUSEHOLD_KEY, id);
  } catch {
    // Storage unavailable (private mode etc.): just don't remember it.
  }
}

const INVITE_KEY = 'wattsplit.invite';

// ?invite=CODE from an invite link. Kept in storage until it's used, because
// signing in comes first; removed from the address bar straight away.
function takeInviteCode() {
  let fromUrl = null;
  try {
    const params = new URLSearchParams(window.location.search);
    fromUrl = params.get('invite');
    if (fromUrl) {
      params.delete('invite');
      const query = params.toString();
      window.history.replaceState(
        null,
        '',
        window.location.pathname + (query ? `?${query}` : '') + window.location.hash
      );
      localStorage.setItem(INVITE_KEY, fromUrl);
    }
    return fromUrl || localStorage.getItem(INVITE_KEY);
  } catch {
    return fromUrl;
  }
}

function clearInviteCode() {
  try {
    localStorage.removeItem(INVITE_KEY);
  } catch {
    // Nothing stored.
  }
}

// ?household=ID from a settle-up email: open that household on My dashboard.
// The link only opens the app; it never confirms anything.
function takeHouseholdLink() {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('household');
    if (!id) return;
    params.delete('household');
    const query = params.toString();
    window.history.replaceState(
      null,
      '',
      window.location.pathname + (query ? `?${query}` : '') + window.location.hash
    );
    storeHousehold(id);
    localStorage.setItem('wattsplit.view', 'mine');
  } catch {
    // Storage unavailable: the app opens on its first household.
  }
}

function CenteredMessage({ children }) {
  return <div className="flex min-h-screen items-center justify-center p-4">{children}</div>;
}

function Notice({ notice, onClose }) {
  if (!notice) return null;
  return (
    <div className="px-4 pt-3 md:px-6 lg:px-8">
      <Feedback
        className="mx-auto max-w-app"
        variant={notice.tone === 'success' ? 'success' : 'destructive'}
        onRetry={notice.retry}
        onDismiss={onClose}
      >
        {notice.text}
      </Feedback>
    </div>
  );
}

function Root() {
  // undefined = still checking for an existing session.
  const [session, setSession] = useState(undefined);
  const [households, setHouseholds] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [addingHousehold, setAddingHousehold] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [error, setError] = useState(null);
  // Invite link: its code, who it's for (shown before sign-in), and the outcome.
  const [inviteCode, setInviteCode] = useState(takeInviteCode);
  useState(takeHouseholdLink); // once, before households load
  const [invite, setInvite] = useState(null);
  const [notice, setNotice] = useState(null);
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const [householdAttempt, setHouseholdAttempt] = useState(0);
  const [loadedUser, setLoadedUser] = useState(null);
  const acceptance = useRef(null);
  const retryHouseholds = () => {
    setError(null);
    setHouseholdAttempt((attempt) => attempt + 1);
  };

  const dropInvite = useCallback(() => {
    clearInviteCode();
    setInviteCode(null);
    setInvite(null);
  }, []);

  useEffect(() => {
    if (!inviteCode || session !== null) return;
    let current = true;
    lookupInvite(inviteCode)
      .then((result) => {
        if (!current) return;
        setInvite(result);
        setNotice(null);
      })
      .catch((err) => {
        if (!current) return;
        if (expiredInvite(err)) dropInvite();
        setNotice({
          tone: 'error',
          text: err.message,
          retry: expiredInvite(err) ? null : () => setLookupAttempt((n) => n + 1),
        });
      });
    return () => { current = false; };
  }, [inviteCode, session, lookupAttempt, dropInvite]);

  useEffect(() => {
    if (!supabase) return undefined;
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next) {
        setLoadedUser(null);
        setError(null);
        setAddingHousehold(false);
        setShowAccount(false);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user?.id;

  useEffect(() => {
    if (!userId) return;
    let current = true;
    (async () => {
      // Signed in with an invite pending: accept it first, then open that household.
      if (inviteCode) {
        try {
          const key = `${userId}:${inviteCode}`;
          if (acceptance.current?.key !== key) {
            const request = acceptInvite(inviteCode, userId).finally(() => {
              if (acceptance.current?.request === request) acceptance.current = null;
            });
            acceptance.current = { key, request };
          }
          const joined = await acceptance.current.request;
          if (!current) return;
          storeHousehold(joined.id);
          try {
            localStorage.setItem('wattsplit.view', 'mine');
          } catch {
            // Storage unavailable: App opens on its default tab.
          }
          setNotice({ tone: 'success', text: `You've joined ${joined.name}. Welcome!` });
          setAddingHousehold(false);
          dropInvite();
        } catch (err) {
          if (!current) return;
          if (expiredInvite(err)) dropInvite();
          setNotice({
            tone: 'error',
            text: err.message,
            retry: err.status === undefined || err.status >= 500 || err.status === 429
              ? retryHouseholds
              : null,
          });
        }
      }
      const list = await getHouseholds();
      if (!current) return;
      setHouseholds(list);
      const stored = readStoredHousehold();
      setActiveId(list.some((h) => h.id === stored) ? stored : list[0]?.id ?? null);
      setLoadedUser(userId);
    })().catch((err) => { if (current) setError({ userId, message: err.message }); });
    return () => { current = false; };
    // Acceptance may clear the code before the household request finishes.
  }, [userId, householdAttempt, dropInvite]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectHousehold = (id) => {
    storeHousehold(id);
    setActiveId(id);
    setAddingHousehold(false);
  };

  const handleHouseholdReady = (household) => {
    setHouseholds((prev) =>
      prev.some((h) => h.id === household.id) ? prev : [...prev, household]
    );
    selectHousehold(household.id);
  };

  const signOut = () => supabase.auth.signOut();

  const handleAccountDeleted = () => {
    setShowAccount(false);
    setNotice({ tone: 'success', text: 'Your account has been deleted.' });
    signOut();
  };

  if (!supabaseConfigured) {
    return (
      <CenteredMessage>
        <ErrorAlert message="Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in .env and rebuild." />
      </CenteredMessage>
    );
  }

  if (session === undefined) return <LoadingSpinner />;
  if (!session) {
    return (
      <>
        <Notice notice={notice} onClose={() => setNotice(null)} />
        <AuthScreen invite={invite} />
      </>
    );
  }

  if (error?.userId === userId) {
    return (
      <CenteredMessage>
        <ErrorAlert message={error.message} onRetry={retryHouseholds} />
      </CenteredMessage>
    );
  }

  if (households === null || loadedUser !== userId) return <LoadingSpinner />;

  if (showAccount) {
    return (
      <AccountPage
        email={session.user.email}
        onBack={() => setShowAccount(false)}
        onDeleted={handleAccountDeleted}
      />
    );
  }

  const active = households.find((h) => h.id === activeId) ?? households[0];

  if (!active || addingHousehold) {
    return (
      <>
        <Notice notice={notice} onClose={() => setNotice(null)} />
        <HouseholdSetup
          onDone={handleHouseholdReady}
          onCancel={active ? () => setAddingHousehold(false) : null}
          onSignOut={signOut}
          onAccount={() => setShowAccount(true)}
        />
      </>
    );
  }

  return (
    <Suspense fallback={<LoadingSpinner />}>
      <App
        key={`${userId}:${active.id}`}
        userId={userId}
        household={active}
        households={households}
        onHouseholdChange={(id) => id === '__add__' ? setAddingHousehold(true) : selectHousehold(id)}
        email={session.user.email}
        onSignOut={signOut}
        onAccountDeleted={handleAccountDeleted}
        notice={<Notice notice={notice} onClose={() => setNotice(null)} />}
        onHouseholdDeleted={() => {
          setHouseholds((current) => current.filter((h) => h.id !== active.id));
          setNotice({ tone: 'success', text: `Deleted "${active.name}".` });
        }}
        onHouseholdLeft={() => {
          setHouseholds((current) => current.filter((h) => h.id !== active.id));
          setNotice({ tone: 'success', text: `You left "${active.name}".` });
        }}
        onJoinCodeChanged={(code) => {
          setHouseholds((current) => current.map((h) => (h.id === active.id ? { ...h, invite_code: code } : h)));
        }}
      />
    </Suspense>
  );
}

export default Root;

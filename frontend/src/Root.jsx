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
  const tone =
    notice.tone === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : 'border-rose-200 bg-rose-50 text-rose-800';
  return (
    <div className="px-4 pt-3 md:px-6 lg:px-8">
      <div
        className={`mx-auto flex max-w-7xl items-center justify-between gap-3 rounded-lg border px-4 py-2 text-sm ${tone}`}
      >
        <span role={notice.tone === 'success' ? 'status' : 'alert'}>{notice.text}</span>
        {notice.retry && (
          <button onClick={notice.retry} className="btn-secondary min-h-11">Retry</button>
        )}
        <button onClick={onClose} className="min-h-11 px-2 text-xs underline">
          Dismiss
        </button>
      </div>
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
  const [copied, setCopied] = useState(false);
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
  const copyTimer = useRef(null);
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

  useEffect(() => () => clearTimeout(copyTimer.current), []);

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

  const copyInvite = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked: the code is visible on screen anyway.
    }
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
        onBack={() => setShowAccount(false)}
        onDeleted={() => {
          setShowAccount(false);
          setNotice({ tone: 'success', text: 'Your account has been deleted.' });
          signOut();
        }}
      />
    );
  }

  const active = households.find((h) => h.id === activeId);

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
    <>
      <div className="border-b border-slate-200 bg-white px-4 py-3 md:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-lg font-bold text-indigo-600">wattSplit</span>
            <select
              aria-label="Household"
              value={active.id}
              onChange={(e) =>
                e.target.value === '__add__'
                  ? setAddingHousehold(true)
                  : selectHousehold(e.target.value)
              }
            >
              {households.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
              <option value="__add__">+ Create or join another…</option>
            </select>
            <button
              onClick={() => copyInvite(active.invite_code)}
              className="btn-secondary"
              title="Share this code so flatmates can join"
            >
              Invite code: <span className="font-mono tracking-widest">{active.invite_code}</span>
              {copied && <span className="ml-2 text-emerald-600">Copied</span>}
            </button>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-slate-500">{session.user.email}</span>
            <button onClick={() => setShowAccount(true)} className="btn-secondary">
              Account
            </button>
            <button onClick={signOut} className="btn-secondary">
              Sign out
            </button>
          </div>
        </div>
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <Suspense fallback={<LoadingSpinner />}>
        <App
          key={`${userId}:${active.id}`}
          userId={userId}
          household={active}
          onHouseholdDeleted={() => {
            const rest = households.filter((h) => h.id !== active.id);
            setHouseholds(rest);
            setNotice({ tone: 'success', text: `Deleted "${active.name}".` });
            if (rest.length > 0) selectHousehold(rest[0].id);
            else setActiveId(null);
          }}
        />
      </Suspense>
    </>
  );
}

export default Root;

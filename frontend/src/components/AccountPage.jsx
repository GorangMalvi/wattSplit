import { FormField } from '@/components/molecules';
import { Button, Card, Input } from '@/components/ui';
import { useEffect, useState } from 'react';
import { deleteAccount, getAccount } from '../api';
import ErrorAlert from './ErrorAlert';
import LoadingSpinner from './LoadingSpinner';
import PrivacyLink from './PrivacyLink';

// Account: who you're signed in as, and deleting the account (Google Play requires it).
// onDeleted: after the account is gone (Root signs out). onBack: back to the app.
function AccountPage({ email, onDeleted, onBack, children }) {
  const [account, setAccount] = useState(null);
  const [error, setError] = useState(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    getAccount()
      .then((result) => { if (current) setAccount(result); })
      .catch((err) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [attempt]);

  const remove = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(typed.trim());
      onDeleted();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const households = account?.households ?? [];
  const blocked = households.filter((h) => h.blocks);
  const deleted = households.filter((h) => h.role === 'owner' && h.others === 0);
  const left = households.filter((h) => !h.blocks && !(h.role === 'owner' && h.others === 0));

  return (
    <main className="mx-auto max-w-xl space-y-section p-4 md:p-6">
      <Button variant="secondary" onClick={onBack}>
        ← Back
      </Button>
      <Card>
        <h1 className="text-lg font-semibold text-foreground">Account</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Signed in as <span className="font-medium [overflow-wrap:anywhere]">{account?.email ?? email}</span>
        </p>
        <p className="mt-3 text-sm">
          <PrivacyLink className="text-primary underline" />
        </p>
      </Card>

      {children}
      {!account && (
        error ? <ErrorAlert message={error} onRetry={() => { setError(null); setAttempt(attempt + 1); }} /> : <LoadingSpinner />
      )}

      {account && (
        <Card className="border-destructive/25">
          <h2 className="text-lg font-semibold text-destructive">Delete my account</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            This deletes your sign-in and email address, and removes you from your households. It can&apos;t be undone.
          </p>
          {error && (
            <div className="mt-3">
              <ErrorAlert message={error} />
            </div>
          )}
          {blocked.length > 0 ? (
            <div className="mt-4 break-words rounded-md border border-warning/25 bg-warning/5 px-3 py-2 text-sm text-warning">
              You own {blocked.map((h) => h.name).join(', ')}, which other people have joined. First make one of them the
              owner (Menu → Roommates → Make owner), or delete the household.
            </div>
          ) : (
            <>
              <ul className="mt-4 list-disc space-y-1 break-words pl-5 text-sm text-foreground">
                {deleted.map((h) => (
                  <li key={h.id}>
                    <span className="font-medium">{h.name}</span> is deleted with everything in it (you&apos;re its
                    only member).
                  </li>
                ))}
                {left.map((h) => (
                  <li key={h.id}>
                    You leave <span className="font-medium">{h.name}</span>. Your name, readings and payments stay there,
                    because your flatmates&apos; bills depend on them.
                  </li>
                ))}
                {households.length === 0 && <li>You aren&apos;t in any household.</li>}
              </ul>
              <form onSubmit={remove} className="mt-4 flex flex-wrap items-end gap-3">
                <FormField label="Type DELETE to confirm">
                  <Input
                    id="delete-account-confirm"
                    autoComplete="off"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                  />
                </FormField>
                <Button variant="destructive" type="submit" disabled={busy || typed.trim() !== 'DELETE'}>
                  {busy ? 'Deleting…' : 'Delete my account'}
                </Button>
              </form>
            </>
          )}
        </Card>
      )}
    </main>
  );
}

export default AccountPage;

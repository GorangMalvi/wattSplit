import { Feedback, FormField } from '@/components/molecules';
import { Button, Card, Input } from '@/components/ui';
import { useState } from 'react';
import { createHousehold, joinHousehold } from '../api';

function HouseholdSetup({ onDone, onCancel, onSignOut, onAccount }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const run = async (action) => {
    setBusy(true);
    setError(null);
    try {
      onDone(await action());
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const handleCreate = (e) => {
    e.preventDefault();
    run(() => createHousehold(name.trim()));
  };

  const handleJoin = (e) => {
    e.preventDefault();
    run(() => joinHousehold(code.trim()));
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-2xl space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Set up your flat</h1>
          <p className="text-sm text-muted-foreground">
            Create a household for your flat, or join one a flatmate already created.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card asChild className="flex flex-col gap-3">
            <form onSubmit={handleCreate}>
              <h2 className="text-lg font-semibold">Create a household</h2>
              <FormField label="Name">
                <Input
                  id="household-name"
                  required
                  maxLength={80}
                  placeholder="e.g. Golf Flat 1"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </FormField>
              <Button type="submit" disabled={busy || !name.trim()}>Create</Button>
            </form>
          </Card>

          <Card asChild className="flex flex-col gap-3">
            <form onSubmit={handleJoin}>
              <h2 className="text-lg font-semibold">Join with a code</h2>
              <FormField label="Household code" description="You can also use the personal invite code from your email.">
                <Input
                  id="invite-code"
                  required
                  maxLength={16}
                  placeholder="e.g. K7Q2M9XD"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  className="uppercase tracking-widest"
                />
              </FormField>
              <Button type="submit" disabled={busy || !code.trim()}>Join</Button>
            </form>
          </Card>
        </div>

        {error && <Feedback>{error}</Feedback>}

        <div className="flex flex-wrap gap-3">
          {onCancel && (
            <Button variant="secondary" onClick={onCancel}>
              Back to dashboard
            </Button>
          )}
          {onAccount && (
            <Button variant="secondary" onClick={onAccount}>
              Account
            </Button>
          )}
          <Button variant="secondary" onClick={onSignOut}>
            Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}

export default HouseholdSetup;

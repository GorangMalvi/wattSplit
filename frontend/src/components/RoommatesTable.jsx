import { MonthPicker } from '@/components/molecules/month-picker';
import {
  Button, Input, Label, Table, TableBody, TableCell, TableContainer, TableHead, TableLabel,
  TableHeader, TableRow,
} from '@/components/ui';
import { Checkbox } from '@/components/ui/checkbox';
import { Fragment, useState } from 'react';
import { today } from '../format';

const currentMonth = () => today().slice(0, 7);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function CopyButton({ text, label }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked: the text is on screen to copy by hand.
    }
  };
  return (
    <Button variant="secondary" size="sm" type="button" onClick={copy} className="px-2 py-1">
      {copied ? 'Copied' : label}
    </Button>
  );
}

// What was sent: email status plus the link/code to share another way.
function InviteResult({ invite, onClose }) {
  return (
    <div className="space-y-2 rounded-lg border border-primary/15 bg-accent/60 p-3 text-sm">
      {invite.email_sent === false ? (
        <p className="text-warning">
          Couldn't email {invite.email}
          {invite.email_error ? ` (${invite.email_error})` : ''}. Share the link or code yourself.
        </p>
      ) : invite.email_sent ? (
        <p className="text-success">Invite emailed to {invite.email}.</p>
      ) : (
        <p className="text-muted-foreground">Invite for {invite.email}.</p>
      )}
      {invite.link && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Link:</span>
          <code className="break-all rounded bg-card px-2 py-1 text-xs">{invite.link}</code>
          <CopyButton text={invite.link} label="Copy link" />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">Code:</span>
        <code className="rounded bg-card px-2 py-1 font-mono tracking-widest">{invite.code}</code>
        <CopyButton text={invite.code} label="Copy code" />
        <span className="text-xs text-muted-foreground">
          (wattSplit → Join with a code, signed in as {invite.email})
        </span>
      </div>
      <Button variant="secondary" size="sm" type="button" onClick={onClose} className="px-2 py-1">
        Done
      </Button>
    </div>
  );
}

function RoommateRow({ roommate, columns, readOnly, loading, onUpdate, children }) {
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState(null);
  const { id, name, join_date, leave_date, is_active } = roommate;
  const displayed = draft ?? roommate;

  const save = async (changes) => {
    if (draft || loading || readOnly) return;
    if (Object.entries(changes).every(([field, value]) => roommate[field] === value)) return;
    const update = { name, join_date, leave_date, is_active, ...changes };
    setDraft(update);
    setError(null);
    try {
      await onUpdate(id, update);
    } catch (err) {
      setError(err.message);
    } finally {
      setDraft(null);
    }
  };

  return (
    <>
      <TableRow>
        <TableCell className="font-medium"><TableLabel>{name}</TableLabel></TableCell>
        <TableCell>
          <MonthPicker
            label={`Joined month for ${name}`}
            value={displayed.join_date}
            placeholder="Set month"
            clearable
            disabled={loading || readOnly || Boolean(draft)}
            onValueChange={(join_date) => save({ join_date })}
          />
        </TableCell>
        <TableCell>
          <MonthPicker
            label={`Left month for ${name}`}
            value={displayed.leave_date}
            placeholder="Set month"
            clearable
            disabled={loading || readOnly || Boolean(draft)}
            onValueChange={(leave_date) => save({ leave_date })}
          />
        </TableCell>
        <TableCell className="text-center">
          <Checkbox
            aria-label={`${name} is active`}
            aria-disabled={Boolean(draft)}
            title="Turning this off sets the last active month from the latest reading"
            checked={displayed.is_active}
            disabled={loading || readOnly}
            onCheckedChange={(is_active) => save({ is_active })}
          />
          <span role="status" className="sr-only">{draft ? `Saving ${name}…` : ''}</span>
        </TableCell>
        {children}
      </TableRow>
      {error && (
        <TableRow>
          <TableCell colSpan={columns}>
            <p role="alert" className="break-words text-sm text-destructive">Could not save {name}. {error}</p>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

// readOnly: members see the list; only the owner edits it. onUnlink: owner detaches a login.
// Owner only: invites (pending, by roommate), onInvite(roommateId, email) -> invite,
// onRevokeInvite(inviteId). onAdd(payload, email) may return { invite } when an email was given.
function RoommatesTable({
  roommates,
  onAdd,
  onUpdate,
  onUnlink,
  loading,
  readOnly = false,
  invites = [],
  onInvite,
  onRevokeInvite,
  onMakeOwner,
  myRoommateId,
}) {
  const [newRoommate, setNewRoommate] = useState({ name: '', join_date: currentMonth(), email: '' });
  const [inviteFor, setInviteFor] = useState(null); // roommate id with the email form open
  const [inviteEmail, setInviteEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState({}); // roommate id -> last invite sent
  const [ownerFor, setOwnerFor] = useState(null); // roommate id being confirmed as the new owner
  const canInvite = !readOnly && Boolean(onInvite);
  const columns = canInvite ? 5 : 4;
  const pendingFor = (id) => invites.find((i) => i.roommate_id === id);

  const addNew = async () => {
    const name = newRoommate.name.trim();
    const email = newRoommate.email.trim();
    if (!name || (email && !EMAIL_RE.test(email))) return;
    setNewRoommate({ name: '', join_date: currentMonth(), email: '' });
    const added = await onAdd(
      { name, join_date: newRoommate.join_date, leave_date: '', is_active: true },
      email || null
    );
    if (added?.invite) setResults((r) => ({ ...r, [added.roommate.id]: added.invite }));
  };

  const openInvite = (rm) => {
    setInviteFor(rm.id);
    setInviteEmail(pendingFor(rm.id)?.email || '');
  };

  const sendInvite = async (e) => {
    e.preventDefault();
    if (!EMAIL_RE.test(inviteEmail.trim())) return;
    setSending(true);
    const invite = await onInvite(inviteFor, inviteEmail.trim());
    setSending(false);
    if (invite) {
      setResults((r) => ({ ...r, [inviteFor]: invite }));
      setInviteFor(null);
    }
  };

  const inviteCell = (rm) => {
    if (rm.linked) {
      if (rm.id === myRoommateId) return <span className="text-xs text-success">Linked</span>;
      return ownerFor === rm.id ? (
        <span className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Make {rm.name} the owner? You become a member.</span>
          <Button size="sm"
            onClick={async () => {
              setOwnerFor(null);
              await onMakeOwner(rm.id);
            }}
            disabled={loading}
            className="px-2 py-1"
          >
            Yes, make owner
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setOwnerFor(null)} className="px-2 py-1">
            No
          </Button>
        </span>
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-success">Linked</span>
          {onMakeOwner && (
            <Button variant="secondary" size="sm" onClick={() => setOwnerFor(rm.id)} disabled={loading} className="whitespace-nowrap px-2 py-1">
              Make owner
            </Button>
          )}
          {onUnlink && (
            <Button variant="ghost" size="sm" onClick={() => onUnlink(rm.id)} disabled={loading} className="px-2 py-1">
              Unlink
            </Button>
          )}
        </span>
      );
    }
    const pending = pendingFor(rm.id);
    if (!pending) {
      return (
        <Button variant="secondary" size="sm" onClick={() => openInvite(rm)} disabled={loading} className="px-3 py-1">
          Invite
        </Button>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground" title={`Invite sent to ${pending.email}`}>
          Invited · {pending.email}
        </span>
        {pending.link ? (
          <CopyButton text={pending.link} label="Copy link" />
        ) : (
          <CopyButton text={pending.code} label="Copy code" />
        )}
        <Button variant="secondary" size="sm" onClick={() => openInvite(rm)} disabled={loading} className="px-2 py-1">
          Resend
        </Button>
        <Button variant="destructive" size="sm"
          onClick={() => onRevokeInvite(pending.id)}
          disabled={loading}
          className="px-2 py-1"
        >
          Revoke
        </Button>
      </div>
    );
  };

  return (
    <TableContainer>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[var(--width-table-key)] min-w-[var(--width-table-key)]">Name</TableHead>
            <TableHead className="min-w-24">Joined</TableHead>
            <TableHead className="min-w-24">Left</TableHead>
            <TableHead className="text-center">Active</TableHead>
            {canInvite && <TableHead>Invite</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {roommates.map((rm) => (
            <Fragment key={rm.id}>
              <RoommateRow roommate={rm} columns={columns} loading={loading} readOnly={readOnly} onUpdate={onUpdate}>
                {canInvite && <TableCell>{inviteCell(rm)}</TableCell>}
              </RoommateRow>
              {canInvite && inviteFor === rm.id && (
                <TableRow>
                  <TableCell colSpan={columns}>
                    <form onSubmit={sendInvite} className="flex flex-wrap items-center gap-2">
                      <Label htmlFor={`invite-email-${rm.id}`}>
                        Invite {rm.name} by email:
                      </Label>
                      <Input
                        id={`invite-email-${rm.id}`}
                        type="email"
                        required
                        placeholder="flatmate@example.com"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        className="min-w-0 flex-1"
                      />
                      <Button
                        type="submit"
                        disabled={sending || !EMAIL_RE.test(inviteEmail.trim())}
                      >
                        {sending ? 'Sending…' : 'Send invite'}
                      </Button>
                      <Button variant="secondary" type="button" onClick={() => setInviteFor(null)}>
                        Cancel
                      </Button>
                    </form>
                  </TableCell>
                </TableRow>
              )}
              {canInvite && results[rm.id] && (
                <TableRow>
                  <TableCell colSpan={columns}>
                    <InviteResult
                      invite={results[rm.id]}
                      onClose={() => setResults(({ [rm.id]: _, ...rest }) => rest)}
                    />
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          ))}
          {!readOnly && (
            <TableRow>
              <TableCell>
                <Input
                  placeholder="Roommate name"
                  maxLength={80}
                  value={newRoommate.name}
                  disabled={loading}
                  onChange={(e) => setNewRoommate({ ...newRoommate, name: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && addNew()}
                />
              </TableCell>
              <TableCell>
                <MonthPicker
                  label="New roommate’s joined month"
                  value={newRoommate.join_date}
                  disabled={loading}
                  onValueChange={(join_date) => setNewRoommate((current) => ({ ...current, join_date }))}
                />
              </TableCell>
              {canInvite ? (
                <TableCell colSpan={2}>
                  <Input
                    type="email"
                    aria-label="New roommate's email (optional)"
                    placeholder="Email (optional)"
                    value={newRoommate.email}
                    disabled={loading}
                    onChange={(e) => setNewRoommate({ ...newRoommate, email: e.target.value })}
                    onKeyDown={(e) => e.key === 'Enter' && addNew()}
                    className="w-full"
                  />
                </TableCell>
              ) : (
                <TableCell />
              )}
              <TableCell className={canInvite ? '' : 'text-center'}>
                <Button
                  onClick={addNew}
                  disabled={
                    loading ||
                    !newRoommate.name.trim() ||
                    (newRoommate.email.trim() !== '' && !EMAIL_RE.test(newRoommate.email.trim()))
                  }
                >
                  {newRoommate.email.trim() ? 'Add & invite' : 'Add'}
                </Button>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export default RoommatesTable;

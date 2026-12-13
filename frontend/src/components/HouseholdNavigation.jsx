import { ConfirmDialog, FormField } from '@/components/molecules';
import {
  Button, Card, Input, Sheet, SheetClose, SheetContent, SheetDescription,
  SheetTitle, SheetTrigger, Typography,
} from '@/components/ui';
import { Select } from '@/components/ui/select';
import { useEffect, useRef, useState } from 'react';
import { useHouseholdApi } from '../householdApi';
import AccountPage from './AccountPage';
import ErrorAlert from './ErrorAlert';
import styles from './HouseholdNavigation.module.css';
import {
  AccountIcon, CloseIcon, HomeIcon, InviteIcon, PeopleIcon, PersonIcon, SettingsIcon, SignOutIcon,
} from './icons';

const ICONS = {
  mine: PersonIcon,
  household: HomeIcon,
  roommates: PeopleIcon,
  invite: InviteIcon,
  account: AccountIcon,
  settings: SettingsIcon,
};

// True once the page has scrolled, so the header can lift off the content with a shadow.
function useScrolled() {
  const [scrolled, setScrolled] = useState(() => window.scrollY > 4);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return scrolled;
}

function InviteMembers({ code, isOwner, onCodeChanged }) {
  const { newJoinCode } = useHouseholdApi();
  const [feedback, setFeedback] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const newCodeButton = useRef(null);

  const replace = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onCodeChanged(await newJoinCode());
      setFeedback('New invite code ready. The old one no longer works.');
      setConfirm(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setFeedback('Invite code copied.');
    } catch {
      setFeedback('Could not copy. Select the code to copy it manually.');
    }
  };

  return (
    <Card className={styles.stackedCard}>
      <Typography as="h1" variant="section-heading">Invite members</Typography>
      <Typography as="p" tone="muted">Share this invite code with your flatmates so they can join.</Typography>
      <div className={styles.inviteActions}>
        <code className={styles.inviteCode}>{code}</code>
        <Button variant="secondary" onClick={copy}>Copy invite code</Button>
        {isOwner && (
          <Button ref={newCodeButton} variant="outline" onClick={() => { setError(null); setConfirm(true); }}>
            New code
          </Button>
        )}
      </div>
      <Typography as="p" tone="muted" role="status">{feedback}</Typography>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Replace the invite code?"
        confirmLabel="Replace code"
        pendingLabel="Replacing…"
        pending={busy}
        error={error}
        onConfirm={replace}
        returnFocus={() => newCodeButton.current?.focus()}
      >
        The current code stops working, so nobody else can join with it. People who already joined stay.
      </ConfirmDialog>
    </Card>
  );
}

function AccountRoommate({ roommate, isOwner, onUnlinked }) {
  const { unlinkMyRoommate } = useHouseholdApi();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const unlinkButton = useRef(null);
  const heading = useRef(null);

  const unlink = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await unlinkMyRoommate();
      onUnlinked();
      setConfirm(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className={styles.stackedCard}>
      <Typography as="h2" variant="section-heading" ref={heading} tabIndex={-1}>Linked roommate</Typography>
      {roommate ? (
        <>
          <Typography as="p" tone="muted" className={styles.roommateName}>{roommate.name}</Typography>
          <Button ref={unlinkButton} variant="outline" onClick={() => { setError(null); setConfirm(true); }}>
            Unlink roommate
          </Button>
        </>
      ) : (
        <Typography as="p" tone="muted">Your account has no linked roommate in this household.</Typography>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Unlink roommate?"
        confirmLabel="Unlink roommate"
        pendingLabel="Unlinking…"
        pending={busy}
        error={error}
        onConfirm={unlink}
        returnFocus={() => (unlinkButton.current ?? heading.current)?.focus()}
      >
        Unlink your login from {roommate?.name}?
        {!isOwner && " You'll need the owner's invite to link again."}
      </ConfirmDialog>
    </Card>
  );
}

function MemberList({ household }) {
  const { getMembers, removeMember } = useHouseholdApi();
  const [members, setMembers] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const heading = useRef(null);

  useEffect(() => {
    let active = true;
    getMembers()
      .then((rows) => { if (active) setMembers(rows); })
      .catch((err) => { if (active) setLoadError(err.message); });
    return () => { active = false; };
  }, [household.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const remove = async () => {
    if (busy || !removing) return;
    setBusy(true);
    setError(null);
    try {
      await removeMember(removing.user_id);
      setMembers((current) => current.filter((m) => m.user_id !== removing.user_id));
      setRemoving(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className={styles.stackedCard}>
      <Typography as="h2" variant="section-heading" ref={heading} tabIndex={-1}>Members</Typography>
      <Typography as="p" tone="muted">
        Everyone who has joined {household.name}. Removing someone keeps their roommate and its history.
      </Typography>
      {loadError && <ErrorAlert message={loadError} />}
      {members === null && !loadError && <Typography as="p" tone="muted">Loading members…</Typography>}
      {members && (
        <ul className={styles.memberList}>
          {members.map((m) => (
            <li key={m.user_id} className={styles.memberRow}>
              <div className={styles.memberText}>
                <span className={styles.memberName}>{m.roommate ?? 'No roommate linked'}</span>
                <span className={styles.memberMeta}>
                  {m.email ?? 'Unknown email'}{m.role === 'owner' ? ' · Owner' : ''}
                </span>
              </div>
              {m.role !== 'owner' && (
                <Button variant="outline" size="sm" onClick={() => { setError(null); setRemoving(m); }}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title="Remove member?"
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={busy}
        error={error}
        onConfirm={remove}
        returnFocus={() => heading.current?.focus()}
      >
        {removing?.email} loses access to {household.name}.
        {removing?.roommate && ` ${removing.roommate} stays in the household, unlinked.`}
        {' '}To keep them out, also make a new invite code.
      </ConfirmDialog>
    </Card>
  );
}

function LeaveHousehold({ household, onLeft }) {
  const { leaveHousehold } = useHouseholdApi();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const leaveButton = useRef(null);

  const leave = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await leaveHousehold();
      setConfirm(false);
      onLeft();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Card className={styles.stackedCard}>
      <Typography as="h2" variant="section-heading">Leave household</Typography>
      <Typography as="p" tone="muted">
        Stop being a member of {household.name}. Your roommate and its history stay with the household.
      </Typography>
      <Button ref={leaveButton} variant="outline" onClick={() => { setError(null); setConfirm(true); }}>
        Leave household
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Leave ${household.name}?`}
        confirmLabel="Leave"
        pendingLabel="Leaving…"
        pending={busy}
        error={error}
        onConfirm={leave}
        returnFocus={() => leaveButton.current?.focus()}
      >
        You&apos;ll need a new invite to join again.
      </ConfirmDialog>
    </Card>
  );
}

function HouseholdSettings({ household, onDeleted }) {
  const { deleteHousehold } = useHouseholdApi();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const matches = name.trim() === household.name.trim();

  const remove = async (event) => {
    event.preventDefault();
    if (!matches || busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteHousehold(name.trim());
      onDeleted();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <>
      <Typography as="h1" variant="page-heading">Household settings</Typography>
      <MemberList household={household} />
      <Card className={styles.deleteCard}>
        <Typography as="h2" variant="section-heading" tone="destructive">Delete household</Typography>
        <Typography as="p" tone="muted" className={styles.deleteDescription}>
          Deletes <Typography as="strong" variant="emphasis">{household.name}</Typography> for everyone, including all
          months, meter readings, payments, roommates and members. This can&apos;t be undone.
        </Typography>
        {error && <ErrorAlert message={error} />}
        <form onSubmit={remove} className={styles.deleteForm}>
          <FormField label="Type the household name to confirm">
            <Input
              id="delete-household-name"
              placeholder={household.name}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </FormField>
          <Button variant="destructive" type="submit" disabled={!matches || busy}>
            {busy ? 'Deleting…' : 'Delete household'}
          </Button>
        </form>
      </Card>
    </>
  );
}

function HouseholdNavigation({
  household, households, onHouseholdChange, email, onSignOut, onAccountDeleted,
  onHouseholdDeleted, onHouseholdLeft, onJoinCodeChanged, notice, me, onUnlinked, page, onPageChange,
  roommatesPage, children, dashboardViews, dashboardView,
}) {
  const isOwner = me?.role === 'owner';
  const destinations = [
    ...dashboardViews,
    ['roommates', 'Roommates'],
    ['invite', 'Invite members'],
    ['account', 'Account'],
    ...(isOwner ? [['settings', 'Household settings']] : []),
  ];
  const onDashboard = page === 'dashboard';
  const activeDestination = onDashboard ? dashboardView : page;
  const pageTitle = destinations.find(([id]) => id === activeDestination)?.[1];
  const back = () => onPageChange('dashboard');
  const scrolled = useScrolled();

  return (
    <>
      <header className={styles.header} data-scrolled={scrolled || undefined}>
        <div className={styles.headerLayout}>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Open navigation">
                <span aria-hidden="true" className={styles.menuIcon} />
              </Button>
            </SheetTrigger>
            <SheetContent>
              <div className={styles.drawerHeader}>
                <SheetTitle>wattSplit</SheetTitle>
                <SheetClose asChild>
                  <Button variant="ghost" size="icon" aria-label="Close navigation"><CloseIcon /></Button>
                </SheetClose>
              </div>
              <SheetDescription className={styles.drawerEmail}>{email}</SheetDescription>
              <nav aria-label="App navigation" className={styles.drawerLinks}>
                {destinations.map(([id, label]) => {
                  const DestinationIcon = ICONS[id];
                  return (
                    <SheetClose key={id} asChild>
                      <Button
                        variant="ghost"
                        className={styles.drawerLink}
                        aria-current={activeDestination === id ? 'page' : undefined}
                        onClick={() => onPageChange(id)}
                      >
                        {DestinationIcon && <DestinationIcon className={styles.drawerIcon} />}
                        {label}
                      </Button>
                    </SheetClose>
                  );
                })}
              </nav>
              <SheetClose asChild>
                <Button variant="outline" className={styles.signOut} onClick={onSignOut}>
                  <SignOutIcon />
                  Sign out
                </Button>
              </SheetClose>
            </SheetContent>
          </Sheet>
          <Typography variant="page-title" className={styles.pageTitle} title={pageTitle}>
            {pageTitle}
          </Typography>
          <Select
            aria-label="Household"
            title={household.name}
            value={household.id}
            onValueChange={onHouseholdChange}
            className={styles.switcher}
            options={[
              ...households.map(({ id, name }) => ({ value: id, label: name })),
              { value: '__add__', label: '+ Create or join another…' },
            ]}
          />
        </div>
      </header>
      {notice}
      {page === 'roommates' && (
        <main className={styles.roommatesPage}>
          <Button variant="secondary" onClick={back}>← Back</Button>
          <Typography as="h1" variant="page-heading">Roommates</Typography>
          {roommatesPage}
        </main>
      )}
      {page === 'account' && (
        <AccountPage email={email} onBack={back} onDeleted={onAccountDeleted}>
          {me && <AccountRoommate roommate={me.roommate} isOwner={isOwner} onUnlinked={onUnlinked} />}
          {me && !isOwner && <LeaveHousehold household={household} onLeft={onHouseholdLeft} />}
        </AccountPage>
      )}
      {(page === 'invite' || (page === 'settings' && isOwner)) && (
        <main className={styles.utilityPage}>
          <Button variant="secondary" onClick={back}>← Back</Button>
          {page === 'invite' ? (
            <InviteMembers code={household.invite_code} isOwner={isOwner} onCodeChanged={onJoinCodeChanged} />
          ) : (
            <HouseholdSettings household={household} onDeleted={onHouseholdDeleted} />
          )}
        </main>
      )}
      <div hidden={!onDashboard} className={styles.dashboard}>
        {children}
      </div>
    </>
  );
}

export default HouseholdNavigation;

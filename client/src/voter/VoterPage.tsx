import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { VoterView } from '../../../shared/types';
import { ApiError, api, messageOf } from '../api';
import { APP_NAME, formatTime } from '../lib';
import { AppHeader, ErrorNote } from '../ui/kit';
import { ResultsView } from '../ui/ResultsView';
import { Thumbprint } from '../ui/Thumbprint';
import { Ballot } from './Ballot';

const codeFromUrl = () => decodeURIComponent(window.location.hash.slice(1));

export function VoterPage() {
  const [code, setCode] = useState(codeFromUrl);
  const [view, setView] = useState<VoterView | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(code));

  useEffect(() => {
    const onChange = () => setCode(codeFromUrl());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const load = useCallback(async (quiet = false) => {
    if (!code) { setView(null); return; }
    if (!quiet) { setLoading(true); setView(null); }
    try {
      setView(await api<VoterView>('POST', '/vote/open', { code }));
      setError('');
    } catch (err) {
      // A dropped connection during a background check should not clear the page.
      if (quiet && !(err instanceof ApiError && err.status === 404)) return;
      setView(null);
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => { void load(); }, [load]);

  // While there is nothing to do but wait, check for voting opening or closing.
  const waiting = view !== null && !view.positions && !view.results;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => load(true), 20_000);
    return () => clearInterval(timer);
  }, [waiting, load]);

  if (loading) return <Page><p role="status">Opening your ballot…</p></Page>;
  if (!view) return <EnterCode initial={code} error={error} retry={load} />;

  const { election } = view;
  if (view.results) {
    return <Page title={election.title} intro={`Voting closed ${formatTime(election.closesAt)}.`}><ResultsView results={view.results} /></Page>;
  }
  if (view.positions) return <Ballot key={code} view={view} code={code} onCast={setView} onStale={() => load()} />;
  if (view.hasVoted) {
    return (
      <Page title="Your ballot is in">
        <Thumbprint className="h-32" />
        <p className="text-lg">Thank you, {view.voterName}. Your vote in {election.title} has been counted, and your code cannot be used to vote again.</p>
        <p className="text-muted">Your choices are stored without your name. Come back to this link after {formatTime(election.closesAt)} to see the results.</p>
      </Page>
    );
  }
  return (
    <Page title={election.title}>
      <p className="text-lg">Hello {view.voterName}. Your code works.</p>
      {election.phase === 'draft'
        ? <p>The ballot is still being prepared. Keep your link and come back when voting opens.</p>
        : <p>Voting opens {formatTime(election.opensAt)} and closes {formatTime(election.closesAt)}. This page will show your ballot when it opens.</p>}
    </Page>
  );
}

function Page({ title, intro, children }: { title?: string; intro?: string; children: ReactNode }) {
  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-xl space-y-5 px-4 py-10">
        {title && <h1 className="text-3xl">{title}</h1>}
        {intro && <p className="text-muted">{intro}</p>}
        {children}
      </main>
    </>
  );
}

function EnterCode({ initial, error, retry }: { initial: string; error: string; retry: () => void }) {
  const [value, setValue] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = value.trim().toUpperCase();
    if (next === codeFromUrl()) retry();
    else window.location.hash = next;
  };
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4 py-10">
      <Thumbprint className="h-24 self-start" />
      <div>
        <h1 className="text-4xl">{APP_NAME}</h1>
        <p className="mt-2 text-muted">To cast your vote, enter the code your election admin sent you.</p>
      </div>
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="mb-1 block font-semibold">Voting code</span>
          <input className="input py-3 text-2xl font-semibold uppercase tracking-widest placeholder:font-normal placeholder:text-rule" value={value}
            onChange={(e) => setValue(e.target.value)} placeholder="ABCD-EFGH" autoComplete="off" autoCapitalize="characters" spellCheck={false} required />
        </label>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn-main w-full py-3 text-lg">Open my ballot</button>
      </form>
    </main>
  );
}

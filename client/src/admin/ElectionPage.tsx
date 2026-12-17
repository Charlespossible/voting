import { useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'wouter';
import type { AuditEntry, ElectionDetail, Results } from '../../../shared/types';
import { api, useAction, useApi } from '../api';
import { formatTime, people, phaseLabel, toInputValue } from '../lib';
import { ConfirmButton, ErrorNote, Field, Modal } from '../ui/kit';
import { ResultsView } from '../ui/ResultsView';
import { BallotTab } from './BallotTab';
import { ElectionForm } from './ElectionList';
import { MembersTab } from './MembersTab';

const tabs = { ballot: 'Ballot', members: 'Members', results: 'Results', activity: 'Activity' };
type Tab = keyof typeof tabs;

export function ElectionPage({ id }: { id: number }) {
  const path = `/admin/elections/${id}`;
  const { data: election, error, reload } = useApi<ElectionDetail>(path, (e) => (e.phase === 'scheduled' || e.phase === 'open' ? 10_000 : null));
  const [chosenTab, setTab] = useState<Tab | null>(null);
  // Kept here so codes survive switching tabs. They are gone after a page reload.
  const [codes, setCodes] = useState<Record<number, string>>({});

  const unsaved = Object.keys(codes).length > 0;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  if (!election) return <main className="pt-8"><ErrorNote>{error?.message}</ErrorNote></main>;
  const tab = chosenTab ?? (election.phase === 'closed' ? 'results' : election.phase === 'open' ? 'members' : 'ballot');
  const post = async (action: string, body?: unknown) => { await api('POST', `${path}/${action}`, body); await reload(); };

  return (
    <main className="pt-8">
      <h1 className="text-3xl">{election.title}</h1>
      <p className="mt-1 text-muted">{formatTime(election.opensAt)} to {formatTime(election.closesAt)}</p>
      <PhasePanel election={election} post={post} reload={reload} path={path} />
      <ErrorNote>{error?.message}</ErrorNote>

      <nav className="mb-6 flex gap-5 overflow-x-auto border-b border-rule">
        {(Object.keys(tabs) as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} aria-current={t === tab ? 'page' : undefined}
            className={`-mb-px min-h-11 shrink-0 border-b-[3px] font-semibold ${t === tab ? 'border-ink' : 'border-transparent text-muted hover:text-text'}`}>
            {tabs[t]}{t === 'members' && ` (${election.voters})`}
          </button>
        ))}
      </nav>

      {tab === 'ballot' && <BallotTab election={election} path={path} reload={reload} />}
      {tab === 'members' && <MembersTab election={election} path={path} reload={reload} codes={codes} addCodes={(more) => setCodes((old) => ({ ...old, ...more }))} />}
      {tab === 'results' && (election.phase === 'closed'
        ? <ResultsTab path={path} />
        : <p className="text-muted">Results are hidden from everyone, including you, until voting closes.</p>)}
      {tab === 'activity' && <ActivityTab path={path} />}
    </main>
  );
}

function PhasePanel({ election: e, post, reload, path }: {
  election: ElectionDetail; post: (action: string, body?: unknown) => Promise<void>; reload: () => Promise<void>; path: string;
}) {
  const [editing, setEditing] = useState(false);
  const [extending, setExtending] = useState(false);
  const [, navigate] = useLocation();

  const withoutCandidates = e.positions.filter((p) => !p.candidates.length);
  const withoutCodes = e.voterList.filter((v) => !v.hasCode).length;
  const todo = [
    !e.positions.length && 'Add the positions people are voting for.',
    withoutCandidates.length > 0 && `Add candidates for ${withoutCandidates.map((p) => p.title).join(', ')}.`,
    !e.voters && 'Add your members.',
    withoutCodes > 0 && `Create voting codes for ${people(withoutCodes)}.`,
    new Date(e.closesAt) <= new Date() && 'Choose a closing time in the future.',
  ].filter(Boolean);
  const opensNow = new Date(e.opensAt) <= new Date();

  return (
    <section aria-label="Status" className="my-6 flex flex-wrap items-center justify-between gap-4 bg-white p-4">
      <div className="min-w-0">
        <p className="font-semibold">{phaseLabel[e.phase]}</p>
        {e.phase === 'draft' && (todo.length
          ? <ul className="mt-1 list-disc pl-5 text-muted">{todo.map((t) => <li key={String(t)}>{t}</li>)}</ul>
          : <p className="text-muted">Everything is ready. Lock the ballot when you are sure it is right.</p>)}
        {e.phase === 'scheduled' && <p className="text-muted">The ballot and member list are locked. Voting opens by itself.</p>}
        {(e.phase === 'open' || e.phase === 'closed') && <p className="text-2xl font-bold tabular-nums">{e.voted} of {e.voters} voted</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {e.phase === 'draft' && <>
          <ConfirmButton label="Delete draft" title="Delete this election?" danger className="btn-text text-danger"
            action={async () => { await api('DELETE', path); navigate('/admin'); }}>
            Its positions, candidates, members and codes will be permanently deleted.
          </ConfirmButton>
          <button className="btn-plain" onClick={() => setEditing(true)}>Edit details</button>
          {!todo.length && (
            <ConfirmButton label={opensNow ? 'Lock ballot and open voting' : 'Lock ballot'} title="Lock the ballot?" className="btn-main" action={() => post('lock')}>
              {opensNow
                ? 'Voting opens straight away. Positions, candidates and members cannot be changed after this.'
                : `Positions, candidates and members cannot be changed while locked. You can unlock until voting opens, ${formatTime(e.opensAt)}.`}
            </ConfirmButton>
          )}
        </>}
        {e.phase === 'scheduled' && <ConfirmButton label="Unlock ballot" title="Unlock the ballot?" action={() => post('unlock')}>You can edit it again, but voting will not open until you lock it.</ConfirmButton>}
        {(e.phase === 'scheduled' || e.phase === 'open') && <button className="btn-plain" onClick={() => setExtending(true)}>Extend closing time</button>}
        {e.phase === 'open' && (
          <ConfirmButton label="Close voting now" title="Close voting now?" danger className="btn-danger" action={() => post('close')}>
            {e.voters - e.voted > 0 && `${people(e.voters - e.voted)} will no longer be able to vote. `}Results are shown to everyone straight away, and voting cannot be reopened.
          </ConfirmButton>
        )}
      </div>
      {editing && (
        <Modal title="Edit details" onClose={() => setEditing(false)}>
          <ElectionForm initial={e} submitLabel="Save changes" onCancel={() => setEditing(false)}
            onSubmit={async (fields) => { await api('PUT', path, fields); await reload(); setEditing(false); }} />
        </Modal>
      )}
      {extending && <ExtendModal closesAt={e.closesAt} onClose={() => setExtending(false)} save={(closesAt) => post('extend', { closesAt })} />}
    </section>
  );
}

function ExtendModal({ closesAt, onClose, save }: { closesAt: string; onClose: () => void; save: (closesAt: string) => Promise<void> }) {
  const [value, setValue] = useState(toInputValue(new Date(new Date(closesAt).getTime() + 3600_000)));
  const { busy, error, act } = useAction();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await act(() => save(new Date(value).toISOString()))) onClose();
  };
  return (
    <Modal title="Extend closing time" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="New closing time" hint={`Currently ${formatTime(closesAt)}. It can only move later.`}>
          <input className="input" type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} required />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-plain" onClick={onClose}>Cancel</button>
          <button className="btn-main" disabled={busy}>Extend closing time</button>
        </div>
      </form>
    </Modal>
  );
}

function ResultsTab({ path }: { path: string }) {
  const { data, error } = useApi<Results>(`${path}/results`);
  return <div className="max-w-xl"><ErrorNote>{error?.message}</ErrorNote>{data && <ResultsView results={data} />}</div>;
}

function ActivityTab({ path }: { path: string }) {
  const { data, error } = useApi<AuditEntry[]>(`${path}/audit`);
  return (
    <>
      <ErrorNote>{error?.message}</ErrorNote>
      <ul className="divide-y divide-rule">
        {data?.map((a) => (
          <li key={a.id} className="flex flex-wrap justify-between gap-x-6 py-3">
            <span><strong>{a.action}</strong> {a.detail}</span>
            <span className="text-sm text-muted">{a.admin}, {formatTime(a.createdAt)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

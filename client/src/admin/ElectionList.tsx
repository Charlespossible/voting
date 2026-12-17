import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import type { ElectionSummary } from '../../../shared/types';
import { api, useAction, useApi } from '../api';
import { formatTime, phaseLabel, toInputValue } from '../lib';
import { ErrorNote, Field, Modal } from '../ui/kit';

export interface ElectionFields { title: string; opensAt: string; closesAt: string }

export function ElectionForm({ initial, submitLabel, onSubmit, onCancel }: {
  initial?: ElectionFields; submitLabel: string; onSubmit: (fields: ElectionFields) => Promise<unknown>; onCancel: () => void;
}) {
  const tomorrow = (hour: number) => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(hour, 0, 0, 0); return d; };
  const [title, setTitle] = useState(initial?.title ?? '');
  const [opens, setOpens] = useState(toInputValue(initial ? new Date(initial.opensAt) : tomorrow(9)));
  const [closes, setCloses] = useState(toInputValue(initial ? new Date(initial.closesAt) : tomorrow(17)));
  const { busy, error, act } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act(() => onSubmit({ title, opensAt: new Date(opens).toISOString(), closesAt: new Date(closes).toISOString() }));
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="2027 executive election" maxLength={160} required /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Voting opens"><input className="input" type="datetime-local" value={opens} onChange={(e) => setOpens(e.target.value)} required /></Field>
        <Field label="Voting closes"><input className="input" type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} required /></Field>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-plain" onClick={onCancel}>Cancel</button>
        <button className="btn-main" disabled={busy}>{submitLabel}</button>
      </div>
    </form>
  );
}

export function ElectionList() {
  const { data, error } = useApi<ElectionSummary[]>('/admin/elections');
  const [creating, setCreating] = useState(false);
  const [, navigate] = useLocation();

  return (
    <main className="pt-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Elections</h1>
        <button className="btn-main" onClick={() => setCreating(true)}>New election</button>
      </div>
      <ErrorNote>{error?.message}</ErrorNote>
      {data?.length === 0 && <p className="text-muted">No elections yet. Create one, then add positions, candidates and members.</p>}
      {data && data.length > 0 && (
        <ul className="divide-y divide-rule border-y border-rule">
          {data.map((e) => (
            <li key={e.id}>
              <Link href={`/admin/elections/${e.id}`} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-4 hover:bg-white/60">
                <span>
                  <span className="block text-lg font-semibold">{e.title}</span>
                  <span className="text-sm text-muted">{formatTime(e.opensAt)} to {formatTime(e.closesAt)}</span>
                </span>
                <span className="text-sm">
                  <strong>{phaseLabel[e.phase]}</strong>{(e.phase === 'open' || e.phase === 'closed') && `, ${e.voted} of ${e.voters} voted`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {creating && (
        <Modal title="New election" onClose={() => setCreating(false)}>
          <ElectionForm submitLabel="Create election" onCancel={() => setCreating(false)} onSubmit={async (fields) => {
            const { id } = await api<{ id: number }>('POST', '/admin/elections', fields);
            navigate(`/admin/elections/${id}`);
          }} />
        </Modal>
      )}
    </main>
  );
}

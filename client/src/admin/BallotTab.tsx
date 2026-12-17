import { useState, type FormEvent } from 'react';
import type { Candidate, ElectionDetail, Position } from '../../../shared/types';
import { api, useAction } from '../api';
import { shrinkPhoto } from '../lib';
import { ConfirmButton, ErrorNote, Field, Modal, Photo } from '../ui/kit';

interface Props { election: ElectionDetail; path: string; reload: () => Promise<void> }

export function BallotTab({ election, path, reload }: Props) {
  const draft = election.phase === 'draft';
  const [editing, setEditing] = useState<{ position: Position; candidate?: Candidate } | null>(null);
  const [renaming, setRenaming] = useState<Position | null>(null);

  return (
    <div className="space-y-6">
      {election.positions.map((p) => (
        <section key={p.id} className="bg-white">
          <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-rule px-4 py-2">
            <h2 className="py-2 text-xl">{p.title}</h2>
            {draft && (
              <div className="flex gap-4">
                <button className="btn-text" onClick={() => setRenaming(p)} aria-label={`Rename ${p.title}`}>Rename</button>
                <ConfirmButton label="Remove" ariaLabel={`Remove ${p.title}`} title={`Remove ${p.title}?`} danger className="btn-text text-danger"
                  action={async () => { await api('DELETE', `${path}/positions/${p.id}`); await reload(); }}>
                  Its candidates will be removed too.
                </ConfirmButton>
              </div>
            )}
          </div>
          <ul className="divide-y divide-rule">
            {p.candidates.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                <Photo candidate={c} className="h-11 w-11" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{c.name}</span>
                  <span className="block text-sm text-muted">{c.manifesto}</span>
                </span>
                {draft && <button className="btn-text" aria-label={`Edit ${c.name}`} onClick={() => setEditing({ position: p, candidate: c })}>Edit</button>}
              </li>
            ))}
          </ul>
          <div className="px-4 pb-3 pt-1">
            {p.candidates.length === 1 && <p className="py-1 text-sm text-muted">Only one candidate, so members vote Yes or No.</p>}
            {draft && <button className="btn-text" aria-label={`Add candidate for ${p.title}`} onClick={() => setEditing({ position: p })}>Add candidate</button>}
          </div>
        </section>
      ))}
      {draft && <AddPosition path={path} reload={reload} first={!election.positions.length} />}

      {renaming && <RenameModal position={renaming} path={path} reload={reload} onClose={() => setRenaming(null)} />}
      {editing && <CandidateModal {...editing} path={path} reload={reload} onClose={() => setEditing(null)} />}
    </div>
  );
}

function AddPosition({ path, reload, first }: { path: string; reload: () => Promise<void>; first: boolean }) {
  const [title, setTitle] = useState('');
  const { busy, error, act } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => { await api('POST', `${path}/positions`, { title }); setTitle(''); await reload(); });
  };
  return (
    <form onSubmit={submit} className="max-w-md space-y-2">
      <Field label={first ? 'First position' : 'Add another position'} hint="Positions appear on the ballot in the order you add them.">
        <span className="flex gap-2">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={first ? 'President' : 'Secretary'} maxLength={120} required />
          <button className="btn-main shrink-0" disabled={busy}>Add position</button>
        </span>
      </Field>
      <ErrorNote>{error}</ErrorNote>
    </form>
  );
}

function RenameModal({ position, path, reload, onClose }: { position: Position; path: string; reload: () => Promise<void>; onClose: () => void }) {
  const [title, setTitle] = useState(position.title);
  const { busy, error, act } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => { await api('PUT', `${path}/positions/${position.id}`, { title }); await reload(); onClose(); });
  };
  return (
    <Modal title="Rename position" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Position"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required /></Field>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-plain" onClick={onClose}>Cancel</button>
          <button className="btn-main" disabled={busy}>Rename</button>
        </div>
      </form>
    </Modal>
  );
}

function CandidateModal({ position, candidate, path, reload, onClose }: {
  position: Position; candidate?: Candidate; path: string; reload: () => Promise<void>; onClose: () => void;
}) {
  const [name, setName] = useState(candidate?.name ?? '');
  const [manifesto, setManifesto] = useState(candidate?.manifesto ?? '');
  // undefined: leave the saved photo alone. null: remove it.
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const { busy, error, act } = useAction();
  const hasPhoto = photo === undefined ? candidate?.hasPhoto : photo !== null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => {
      const body = { name, manifesto, photo };
      if (candidate) await api('PUT', `${path}/candidates/${candidate.id}`, body);
      else await api('POST', `${path}/positions/${position.id}/candidates`, body);
      await reload();
      onClose();
    });
  };

  return (
    <Modal title={candidate ? `Edit ${candidate.name}` : `Add candidate for ${position.title}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required /></Field>
        <Field label="Short manifesto (optional)" hint={`${600 - manifesto.length} characters left`}>
          <textarea className="input" rows={3} value={manifesto} onChange={(e) => setManifesto(e.target.value)} maxLength={600} />
        </Field>
        <div className="flex items-center gap-4">
          {photo
            ? <img src={`data:image/jpeg;base64,${photo}`} alt="" className="h-16 w-16 rounded object-cover" />
            : <Photo candidate={{ id: candidate?.id ?? 0, name: name || '?', hasPhoto: Boolean(hasPhoto) }} className="h-16 w-16" />}
          <label className="btn-plain cursor-pointer focus-within:outline focus-within:outline-[3px] focus-within:outline-ink">
            {hasPhoto ? 'Change photo' : 'Add photo'}
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void act(async () => setPhoto(await shrinkPhoto(file)));
            }} />
          </label>
          {hasPhoto && <button type="button" className="btn-text" onClick={() => setPhoto(null)}>Remove photo</button>}
        </div>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {candidate && <button type="button" className="btn-text mr-auto text-danger" disabled={busy}
            onClick={() => act(async () => { await api('DELETE', `${path}/candidates/${candidate.id}`); await reload(); onClose(); })}>Remove candidate</button>}
          <button type="button" className="btn-plain" onClick={onClose}>Cancel</button>
          <button className="btn-main" disabled={busy}>{candidate ? 'Save changes' : 'Add candidate'}</button>
        </div>
      </form>
    </Modal>
  );
}

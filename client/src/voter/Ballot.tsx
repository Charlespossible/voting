import { useEffect, useState } from 'react';
import type { Choice, Position, VoterView } from '../../../shared/types';
import { api, useAction } from '../api';
import { formatTime } from '../lib';
import { AppHeader, ErrorNote, Photo } from '../ui/kit';
import { Thumbprint } from '../ui/Thumbprint';

type Choices = Record<number, Choice>;

/** The rows a voter can mark for one position. */
function optionsFor(p: Position) {
  const abstain = { key: 'abstain', label: 'Abstain', candidate: null, choice: { positionId: p.id, choice: 'abstain', candidateId: null } as Choice };
  if (p.candidates.length === 1) {
    const [c] = p.candidates;
    return [
      { key: 'for', label: `Yes, elect ${c.name}`, candidate: null, choice: { positionId: p.id, choice: 'for', candidateId: c.id } as Choice },
      { key: 'against', label: 'No', candidate: null, choice: { positionId: p.id, choice: 'against', candidateId: c.id } as Choice },
      abstain,
    ];
  }
  return [
    ...p.candidates.map((c) => ({ key: `c${c.id}`, label: c.name, candidate: c, choice: { positionId: p.id, choice: 'for', candidateId: c.id } as Choice })),
    abstain,
  ];
}

const same = (a: Choice | undefined, b: Choice) => a?.choice === b.choice && a.candidateId === b.candidateId;

export function Ballot({ view, code, onCast, onStale }: {
  view: VoterView; code: string; onCast: (view: VoterView) => void; onStale: () => void;
}) {
  const positions = view.positions!;
  const [choices, setChoices] = useState<Choices>({});
  const [reviewing, setReviewing] = useState(false);
  const { busy, error, act } = useAction();
  const marked = Object.keys(choices).length;
  const complete = marked === positions.length;

  useEffect(() => { window.scrollTo(0, 0); }, [reviewing]);

  const goToNext = () => {
    const next = positions.find((p) => !choices[p.id]);
    if (next) document.getElementById(`position-${next.id}`)?.scrollIntoView({ behavior: 'smooth' });
    else setReviewing(true);
  };
  const cast = () => act(async () =>
    onCast(await api<VoterView>('POST', '/vote/cast', { code, choices: Object.values(choices) })));

  if (reviewing) {
    return (
      <>
        <AppHeader />
        <main className="mx-auto max-w-xl space-y-5 px-4 py-10">
          <h1 className="text-3xl">Check your ballot</h1>
          <p>Once you cast it, your ballot cannot be changed or withdrawn.</p>
          <dl className="paper divide-y divide-rule">
            {positions.map((p) => (
              <div key={p.id} className="flex items-center gap-4 px-4 py-3">
                <div className="flex-1">
                  <dt className="text-muted">{p.title}</dt>
                  <dd className="text-lg font-semibold">{optionsFor(p).find((o) => same(choices[p.id], o.choice))?.label}</dd>
                </div>
                <Thumbprint className="h-11" />
              </div>
            ))}
          </dl>
          {error && (
            <ErrorNote>
              {error} <button type="button" className="underline" onClick={onStale}>Check my ballot status</button>
            </ErrorNote>
          )}
          <div className="flex flex-col gap-3 sm:flex-row-reverse">
            <button className="btn-main flex-1 py-3 text-lg" disabled={busy} onClick={cast}>{busy ? 'Casting…' : 'Cast my ballot'}</button>
            <button className="btn-plain flex-1 py-3" disabled={busy} onClick={() => setReviewing(false)}>Change my choices</button>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-xl px-4 pb-32 pt-10">
        <h1 className="text-3xl">{view.election.title}</h1>
        <p className="mt-2 text-muted">
          Voting as {view.voterName}. Mark one box for each position. Voting closes {formatTime(view.election.closesAt)}.
        </p>
        <div className="mt-8 space-y-8">
          {positions.map((p) => (
            <fieldset key={p.id} id={`position-${p.id}`} className="paper scroll-mt-4">
              <legend className="sr-only">{p.title}</legend>
              <div aria-hidden="true" className="border-b border-text px-4 py-3">
                <h2 className="text-xl">{p.title}</h2>
              </div>
              {p.candidates.length === 1 && (
                <div className="flex gap-3 border-b border-rule px-4 py-4">
                  <Photo candidate={p.candidates[0]} />
                  <div>
                    <p className="text-lg font-semibold">{p.candidates[0].name}</p>
                    <p className="text-sm text-muted">{p.candidates[0].manifesto || 'Standing unopposed.'}</p>
                  </div>
                </div>
              )}
              <div className="divide-y divide-rule">
                {optionsFor(p).map((o) => {
                  const on = same(choices[p.id], o.choice);
                  return (
                    <label key={o.key} className={`flex cursor-pointer items-stretch focus-within:outline focus-within:outline-[3px] focus-within:-outline-offset-2 focus-within:outline-ink ${on ? 'bg-ink-wash' : ''}`}>
                      <input type="radio" name={`position-${p.id}`} className="sr-only" checked={on}
                        onChange={() => setChoices({ ...choices, [p.id]: o.choice })} />
                      <span className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3">
                        {o.candidate && <Photo candidate={o.candidate} />}
                        <span className="min-w-0">
                          <span className={`block ${o.candidate ? 'text-lg font-semibold' : 'font-medium'}`}>{o.label}</span>
                          {o.candidate?.manifesto && <span className="block text-sm text-muted">{o.candidate.manifesto}</span>}
                        </span>
                      </span>
                      <span className={`flex w-20 shrink-0 items-center justify-center border-l border-text ${o.candidate ? 'min-h-24' : 'min-h-16'}`}>
                        {on && <Thumbprint className={`print-mark ${o.candidate ? 'h-20' : 'h-14'}`} />}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
      </main>
      <div className="fixed inset-x-0 bottom-0 border-t border-text bg-white">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-4 px-4 py-3">
          <p role="status" className="tabular-nums">{marked} of {positions.length} marked</p>
          <button className={complete ? 'btn-main' : 'btn-plain'} onClick={goToNext}>{complete ? 'Check my ballot' : 'Go to next position'}</button>
        </div>
      </div>
    </>
  );
}

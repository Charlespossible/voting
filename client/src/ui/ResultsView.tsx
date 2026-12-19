import type { PositionResult, Results } from '../../../shared/types';
import { people } from '../lib';
import { Photo } from './kit';

function verdict(p: PositionResult) {
  const names = p.candidates.filter((c) => p.winnerIds.includes(c.id)).map((c) => c.name);
  switch (p.outcome) {
    case 'elected': return `${names[0]} is elected`;
    case 'tie': return `Tie between ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    case 'rejected': return `${p.candidates[0].name} is not elected`;
    case 'none': return 'No votes were cast for this position';
  }
}

function Bar({ votes, of, strong }: { votes: number; of: number; strong: boolean }) {
  return (
    <span className="mt-1.5 block h-2 bg-page">
      <span className={`block h-full ${strong ? 'bg-ink' : 'bg-muted'}`} style={{ width: `${of ? (votes / of) * 100 : 0}%` }} />
    </span>
  );
}

export function ResultsView({ results }: { results: Results }) {
  const { voted, voters, codesReissued, membersAdded } = results;
  return (
    <div className="space-y-6">
      <p>
        {voted} of {people(voters)} voted{voters > 0 && ` (${Math.round((voted / voters) * 100)}%)`}.
        {membersAdded > 0 && ` ${people(membersAdded, 'member was', 'members were')} added after the ballot was locked.`}
        {codesReissued > 0 && ` ${people(codesReissued, 'voting code was', 'voting codes were')} replaced after the ballot was locked.`}
      </p>
      {results.positions.map((p) => (
        <section key={p.id} className="paper">
          <header className="border-b border-text px-4 py-3">
            <h2 className="text-xl">{p.title}</h2>
            <p className={p.outcome === 'elected' ? 'font-semibold text-ink' : 'font-semibold'}>{verdict(p)}</p>
            {p.outcome === 'tie' && <p className="text-sm text-muted">The group needs to decide how to settle this, for example with a runoff.</p>}
          </header>
          <ul className="divide-y divide-rule">
            {[...p.candidates].sort((a, b) => b.votes - a.votes).map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                <Photo candidate={c} className="h-11 w-11" />
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-3">
                    <span className="font-semibold">{c.name}</span>
                    <span className="shrink-0 tabular-nums">{p.against === null ? people(c.votes, 'vote') : `${c.votes} Yes`}</span>
                  </span>
                  <Bar votes={c.votes} of={voted} strong={p.winnerIds.includes(c.id)} />
                </span>
              </li>
            ))}
            {p.against !== null && (
              <li className="px-4 py-3 pl-[4.5rem]">
                <span className="flex justify-between"><span>Against</span><span className="tabular-nums">{p.against} No</span></span>
                <Bar votes={p.against} of={voted} strong={false} />
              </li>
            )}
            <li className="flex justify-between px-4 py-3 text-muted"><span>Abstained</span><span className="tabular-nums">{p.abstained}</span></li>
          </ul>
        </section>
      ))}
    </div>
  );
}

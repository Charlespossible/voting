import { useState, type FormEvent } from 'react';
import type { ElectionDetail, Voter } from '../../../shared/types';
import { api, useAction } from '../api';
import { parseMembers, people, voteLink, whatsappLink } from '../lib';
import { ConfirmButton, ErrorNote, Field } from '../ui/kit';

export function MembersTab({ election, path, reload }: { election: ElectionDetail; path: string; reload: () => Promise<void> }) {
  const draft = election.phase === 'draft';
  const [copied, setCopied] = useState('');
  const { busy, error, act } = useAction();
  const withoutCodes = election.voterList.filter((v) => !v.hasCode).length;
  const ready = election.voterList.flatMap((v) => (v.code ? [{ ...v, code: v.code }] : []));
  const unsent = ready.filter((v) => !v.sentBy).length;

  const createCodes = () => act(async () => { await api('POST', `${path}/codes`); await reload(); });
  const reissue = async (v: Voter) => { await api('POST', `${path}/voters/${v.id}/reissue`); await reload(); };
  const markSent = (v: Voter) => act(async () => { await api('POST', `${path}/voters/${v.id}/sent`, { code: v.code }); await reload(); });
  const copy = (code: string) => act(async () => {
    await navigator.clipboard.writeText(voteLink(code)).catch(() => { throw new Error(`Could not copy. The link is ${voteLink(code)}`); });
    setCopied(code);
  });

  const download = () => {
    // Names that start with = + - or @ would run as formulas in Excel.
    const cell = (s: string) => `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
    const csv = [['Name', 'Phone', 'Code', 'Link'], ...ready.map((v) => [v.name, v.phone, v.code, voteLink(v.code)])]
      .map((r) => r.map(cell).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv' }));
    a.download = 'voting-codes.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-6">
      {draft && <AddMembers path={path} reload={reload} />}
      <ErrorNote>{error}</ErrorNote>

      {withoutCodes > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4">
          <p>{people(withoutCodes)} {withoutCodes === 1 ? 'has' : 'have'} no voting code yet.</p>
          <button className="btn-main" onClick={createCodes} disabled={busy}>Create codes</button>
        </div>
      )}
      {ready.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-ink bg-white p-4">
          <p className="max-w-prose"><strong>{unsent ? `${unsent} of ${people(ready.length, 'code')} not sent yet.` : 'Every code has been sent.'}</strong> All admins can see and send these until the member votes or voting closes.</p>
          <button className="btn-plain" onClick={download}>Download as CSV</button>
        </div>
      )}
      {ready.length > 0 && ['localhost', '127.0.0.1'].includes(window.location.hostname) && (
        <p className="text-sm text-muted">You are on localhost, so these links only open on this computer. Create the real codes on your live site.</p>
      )}

      {election.voterList.length > 0 && (
        <ul className="divide-y divide-rule border-y border-rule">
          {election.voterList.map((v) => {
            const { code } = v;
            const status = v.hasVoted ? 'Voted' : !v.hasCode ? 'No code yet' : v.sentBy ? `Sent by ${v.sentBy}` : code ? 'Not sent' : 'Code cannot be shown. Replace it to send a new one.';
            return (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <span>
                  <span className="block font-semibold">{v.name}</span>
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm text-muted empty:hidden">{[v.phone && `+${v.phone}`, election.phase === 'closed' && !v.hasVoted ? 'Did not vote' : status].filter(Boolean).join(', ')}</span>
                    {code && <span className="font-semibold tracking-wide">{code}</span>}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-x-4">
                  {code && <>
                    <a className={v.sentBy ? 'btn-plain' : 'btn-main'} href={whatsappLink(v, code, election)} target="_blank" rel="noreferrer"
                      aria-label={`Send ${v.name} their link on WhatsApp`} onClick={() => markSent(v)}>
                      {v.sentBy ? 'Send again' : 'Send on WhatsApp'}
                    </a>
                    <button className="btn-text" aria-label={`Copy link for ${v.name}`} onClick={() => copy(code)}>{copied === code ? 'Copied' : 'Copy link'}</button>
                  </>}
                  {v.hasCode && !v.hasVoted && election.phase !== 'closed' && (
                    <ConfirmButton label="Replace code" ariaLabel={`Replace code for ${v.name}`} title={`Replace ${v.name}’s code?`} className="btn-text" action={() => reissue(v)}>
                      Their current link stops working immediately. This is recorded under Activity{!draft && ', and the number of replaced codes is shown with the results'}.
                    </ConfirmButton>
                  )}
                  {draft && (
                    <ConfirmButton label="Remove" ariaLabel={`Remove ${v.name}`} title={`Remove ${v.name}?`} danger className="btn-text text-danger"
                      action={async () => { await api('DELETE', `${path}/voters/${v.id}`); await reload(); }}>
                      They will not be able to vote{v.hasCode && ', and any link you sent them stops working'}.
                    </ConfirmButton>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function AddMembers({ path, reload }: { path: string; reload: () => Promise<void> }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, act } = useAction();
  const members = parseMembers(text);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => {
      const { added, skipped } = await api<{ added: number; skipped: number }>('POST', `${path}/voters`, { members });
      setNote(`Added ${people(added)}.${skipped ? ` Skipped ${skipped} already on the list.` : ''}`);
      setText('');
      await reload();
    });
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Add members" hint="One per line. A phone number is optional, and opens the right WhatsApp chat when you send the link.">
        <textarea className="input" rows={5} value={text} onChange={(e) => { setText(e.target.value); setNote(''); }}
          placeholder={'Amina Bello, 0803 000 0000\nTunde Okafor'} />
      </Field>
      <ErrorNote>{error}</ErrorNote>
      <div className="flex items-center gap-4">
        <button className="btn-main" disabled={busy || !members.length}>{members.length ? `Add ${people(members.length)}` : 'Add members'}</button>
        <p role="status" className="text-muted">{note}</p>
      </div>
    </form>
  );
}

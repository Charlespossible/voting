import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAction } from '../api';
import { APP_NAME } from '../lib';

/** The strip naming the app at the top of every voter page. */
export function AppHeader() {
  return (
    <header className="border-b border-rule">
      <p className="mx-auto max-w-xl px-4 py-3 font-semibold text-ink">{APP_NAME}</p>
    </header>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="border-l-4 border-danger bg-white px-3 py-2 text-danger">{children}</p>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
    </label>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} className="w-[min(32rem,calc(100vw-2rem))] rounded-md bg-white p-5 text-text sm:p-6">
      <h2 className="mb-4 text-xl">{title}</h2>
      {children}
    </dialog>
  );
}

/** A button that explains the consequence and asks before acting. */
export function ConfirmButton({ label, title, children, action, className = 'btn-plain', danger = false, ariaLabel }: {
  label: string; title: string; children: ReactNode; action: () => Promise<unknown>; className?: string; danger?: boolean; ariaLabel?: string;
}) {
  const [asking, setAsking] = useState(false);
  const { busy, error, act } = useAction();
  return (
    <>
      <button type="button" className={className} aria-label={ariaLabel} onClick={() => setAsking(true)}>{label}</button>
      {asking && (
        <Modal title={title} onClose={() => setAsking(false)}>
          <div className="space-y-4">
            <div className="text-muted">{children}</div>
            <ErrorNote>{error}</ErrorNote>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-plain" onClick={() => setAsking(false)}>Cancel</button>
              <button type="button" className={danger ? 'btn-danger' : 'btn-main'} disabled={busy}
                onClick={async () => { if (await act(action)) setAsking(false); }}>{label}</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

export function Photo({ candidate, className = 'h-14 w-14' }: { candidate: { id: number; name: string; hasPhoto: boolean }; className?: string }) {
  if (candidate.hasPhoto) return <img src={`/api/photos/${candidate.id}`} alt="" className={`${className} shrink-0 rounded object-cover`} />;
  const initials = candidate.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return <span aria-hidden="true" className={`${className} flex shrink-0 items-center justify-center rounded bg-page font-semibold text-muted`}>{initials}</span>;
}

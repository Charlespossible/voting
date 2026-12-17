import { useState, type FormEvent } from 'react';
import { Link, Route, Switch } from 'wouter';
import { api, useAction, useApi } from '../api';
import { APP_NAME } from '../lib';
import { ErrorNote, Field } from '../ui/kit';
import { ElectionList } from './ElectionList';
import { ElectionPage } from './ElectionPage';

export function AdminApp() {
  const { data: me, error, reload } = useApi<{ username: string }>('/admin/me');

  if (error?.status === 401) return <SignIn onDone={reload} />;
  if (error && !me) return <main className="p-6"><ErrorNote>{error.message}</ErrorNote></main>;
  if (!me) return null;

  return (
    <div className="mx-auto max-w-4xl px-4 pb-20">
      <header className="flex flex-wrap items-center justify-between gap-x-4 border-b border-rule py-3">
        <Link href="/admin" className="flex min-h-11 items-center font-semibold text-ink">{APP_NAME}</Link>
        <button className="btn-text" onClick={async () => { await api('POST', '/admin/logout'); window.location.reload(); }}>Sign out {me.username}</button>
      </header>
      <Switch>
        <Route path="/admin/elections/:id">{({ id }) => <ElectionPage key={id} id={Number(id)} />}</Route>
        <Route><ElectionList /></Route>
      </Switch>
    </div>
  );
}

function SignIn({ onDone }: { onDone: () => Promise<void> }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, act } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => { await api('POST', '/admin/login', { username, password }); await onDone(); });
  };
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <h1 className="text-3xl">{APP_NAME}</h1>
      <p className="mb-6 mt-2 text-muted">Sign in to manage elections.</p>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Username"><input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required /></Field>
        <Field label="Password"><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></Field>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn-main w-full" disabled={busy}>Sign in</button>
      </form>
    </main>
  );
}

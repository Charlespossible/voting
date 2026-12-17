import '@fontsource-variable/archivo/wdth.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Route, Switch } from 'wouter';
import { AdminApp } from './admin/AdminApp';
import './index.css';
import { VoterPage } from './voter/VoterPage';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Switch>
      <Route path="/admin/*?" component={AdminApp} />
      <Route component={VoterPage} />
    </Switch>
  </StrictMode>,
);

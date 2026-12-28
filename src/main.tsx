import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { watchInstall } from './install';
import { hasUnusableData } from './storage';
import './styles.css';
import { CrashGuard, DataReset } from './ui/DataReset';

watchInstall();

function Root() {
  const [unusable] = useState(() => hasUnusableData(window.localStorage));
  return unusable ? <DataReset /> : <App />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrashGuard>
      <Root />
    </CrashGuard>
  </StrictMode>,
);

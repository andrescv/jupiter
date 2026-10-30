import '@jupitersim/ui/styles.css';
import { App } from '@jupitersim/ui';
import { createRoot } from 'react-dom/client';
import { createWebPlatform } from './platform.web.ts';

createRoot(document.getElementById('root')!).render(<App platform={createWebPlatform()} />);

import '@jupitersim/ui/styles.css';
import { App } from '@jupitersim/ui';
import { createRoot } from 'react-dom/client';
import { createElectronPlatform } from './platform.electron.ts';

const platform = await createElectronPlatform();
createRoot(document.getElementById('root')!).render(<App platform={platform} />);

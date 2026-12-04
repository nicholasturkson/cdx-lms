import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {InterfaceThemeProvider} from './lib/interfaceTheme.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <InterfaceThemeProvider>
    <App />
  </InterfaceThemeProvider>,
);

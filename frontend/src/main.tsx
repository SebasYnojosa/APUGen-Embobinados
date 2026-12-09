import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import App from './App.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { DialogProvider } from './context/DialogContext.tsx';
import ServerWaitingOverlay from './components/ServerWaitingOverlay.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <ServerWaitingOverlay>
          <DialogProvider>
            <AuthProvider>
              <App />
            </AuthProvider>
          </DialogProvider>
        </ServerWaitingOverlay>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>,
);
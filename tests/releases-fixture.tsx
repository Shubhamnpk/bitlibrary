import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import ReleasesPage from '../src/pages/ReleasesPage';
import { initializeEncryptedStorage } from '../src/lib/encrypted-storage';
import '../src/styles/index.css';

const root = createRoot(document.getElementById('root')!);
void initializeEncryptedStorage().finally(() => root.render(
  <MemoryRouter initialEntries={['/releases']}><ReleasesPage onBack={() => {}} /></MemoryRouter>
));

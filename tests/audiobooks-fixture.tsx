import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AudiobooksPage from '../src/pages/AudiobooksPage';
import { initializeEncryptedStorage } from '../src/lib/encrypted-storage';
import '../src/styles/index.css';

const root = createRoot(document.getElementById('root')!);
void initializeEncryptedStorage().finally(() => root.render(
  <React.StrictMode><MemoryRouter initialEntries={['/audiobooks']}>
    <Routes>
      <Route path="/audiobooks" element={<AudiobooksPage onAudiobookClick={() => {}} />} />
      <Route path="/audiobooks/category/:categoryId" element={<AudiobooksPage onAudiobookClick={() => {}} />} />
    </Routes>
  </MemoryRouter></React.StrictMode>
));

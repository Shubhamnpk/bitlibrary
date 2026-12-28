import React from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter, Route, Routes} from 'react-router-dom';
import ResearchPage from '../src/pages/ResearchPage';
import SourcesPage from '../src/pages/SourcesPage';
import {initializeEncryptedStorage} from '../src/lib/encrypted-storage';
import '../src/styles/index.css';

const root = createRoot(document.getElementById('root')!);
void initializeEncryptedStorage().finally(()=>root.render(<React.StrictMode><MemoryRouter initialEntries={['/research']}>
  <div className="mx-auto max-w-7xl px-4 sm:px-6">
    <Routes><Route path="/research" element={<ResearchPage onBookClick={book=>Object.assign(window, {details:book.id})} onRead={book=>Object.assign(window,{read:book.id})} onResultsChange={books=>Object.assign(window,{results:books.map(book=>book.id)})}/>}/><Route path="/sources" element={<SourcesPage onBack={()=>{}}/>}/></Routes>
  </div>
</MemoryRouter></React.StrictMode>));

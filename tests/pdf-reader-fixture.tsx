import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import PDFFlipBook, { type PdfSearchRequest, type PdfSearchResults, type PdfStudySnapshot } from '../src/components/PDFFlipBook';
import '../src/styles/index.css';
import { initializeEncryptedStorage } from '../src/lib/encrypted-storage';

const Harness = () => {
  const [name, setName] = useState('one');
  const [search, setSearch] = useState<PdfSearchRequest>({
    query: '', pageOnly: false, caseSensitive: true, wholeWord: false,
    activeIndex: 0, navRequest: 0, version: 0,
  });
  const [snapshot, setSnapshot] = useState<PdfStudySnapshot>();
  const [results, setResults] = useState<PdfSearchResults>();
  Object.assign(window, {
    switchPdf: setName,
    updatePdfSearch: (query: string, pageOnly = false) => setSearch((current) => ({
      ...current, query, pageOnly, version: current.version + 1,
    })),
    jumpToMatch: (index: number) => setSearch((current) => ({
      ...current, activeIndex: index, navRequest: current.navRequest + 1,
    })),
    pdfSnapshot: snapshot,
    pdfResults: results,
  });
  return <PDFFlipBook
    pdfUrl={`/pdf-regression/${name}.pdf`}
    title={name}
    onLookupWord={(text) => Object.assign(window, { lookedUpText: text })}
    onStudySnapshotChange={setSnapshot}
    searchRequest={search}
    onSearchResultsChange={setResults}
  />;
};
const root = createRoot(document.getElementById('root')!);
void initializeEncryptedStorage().finally(() => root.render(<React.StrictMode><Harness /></React.StrictMode>));

import React, { useState } from 'react';
import { Clipboard, Check, ExternalLink } from 'lucide-react';
import type { Book } from '@/types/index';
import { researchCitation, researchSourceUrl } from '@/lib/research-results';

export default function ResearchCitationActions({ book }: { book: Book }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const source = researchSourceUrl(book);
  const citation = researchCitation(book);
  const copy = async () => {
    try { await navigator.clipboard.writeText(citation); setState('copied'); }
    catch { setState('failed'); }
  };
  return <section aria-label="Research source and citation" className="mb-6 max-w-3xl rounded-lg border border-bit-border bg-bit-panel/25 p-4">
    <h3 className="mb-2 text-xs font-mono font-bold uppercase tracking-widest text-bit-muted">Source & citation</h3>
    <p className="break-words text-sm leading-6 text-bit-text">{citation}</p>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {source && <a href={source} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-md border border-bit-border px-3 text-xs font-semibold text-bit-accent hover:border-bit-accent" aria-label="Open original source"><ExternalLink size={14} /> Original source / DOI</a>}
      <button type="button" onClick={copy} className="inline-flex min-h-10 items-center gap-2 rounded-md border border-bit-border px-3 text-xs font-semibold text-bit-text hover:border-bit-accent" aria-live="polite">{state === 'copied' ? <Check size={14}/> : <Clipboard size={14}/>} {state === 'copied' ? 'Citation copied' : 'Copy citation'}</button>
    </div>
    {state === 'failed' && <p role="status" className="mt-2 text-xs text-bit-muted">Clipboard unavailable. Select and copy the citation above.</p>}
  </section>;
}

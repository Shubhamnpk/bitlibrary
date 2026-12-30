import React, { Children, isValidElement, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Clipboard, ExternalLink, ImageOff } from 'lucide-react';
import { canLoadReleaseImage, releaseHeadingSlug, resolveReleaseMarkdownUrl } from '@/lib/release-markdown';

function plainText(child: React.ReactNode): string {
  if (typeof child === 'string' || typeof child === 'number') return String(child);
  if (isValidElement<{children?: React.ReactNode}>(child)) return plainText(child.props.children);
  return Children.toArray(child).map(item => typeof item === 'object' ? (isValidElement<{children?: React.ReactNode}>(item) ? plainText(item.props.children) : '') : String(item)).join('');
}

function CopyableCode({children}: {children?: React.ReactNode}) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  return <div className="release-code-shell">
    <div className="release-code-toolbar"><span>Code</span><button type="button" aria-label="Copy code block" onClick={async () => {
      try { await navigator.clipboard.writeText(plainText(children)); setCopied('done'); } catch { setCopied('failed'); }
    }}>{copied === 'done' ? <Check size={14}/> : <Clipboard size={14}/>} {copied === 'done' ? 'Copied' : copied === 'failed' ? 'Select to copy' : 'Copy'}</button></div>
    <pre>{children}</pre>
  </div>;
}

function ReleaseImage({src, alt}: {src?: string; alt?: string}) {
  const [failed, setFailed] = useState(false);
  const description = alt?.trim() || 'Release image';
  if (!src || failed || !canLoadReleaseImage(src)) return <span className="release-image-placeholder"><ImageOff size={15}/>{src ? <a href={src} target="_blank" rel="noopener noreferrer">{description} <ExternalLink size={12}/></a> : description}</span>;
  return <a className="release-image-link" href={src} target="_blank" rel="noopener noreferrer">
    <img src={src} alt={description} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)}/>
  </a>;
}

const ReleaseMarkdown = React.memo(function ReleaseMarkdown({ markdown, version, anchor }: { markdown: string; version: string; anchor: string }) {
  const slugs = new Map<string, Map<number, number>>();
  const heading = (tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'): NonNullable<Components['h2']> => ({children, node}) => {
    const base = releaseHeadingSlug(plainText(children)) || 'section';
    const offset = node?.position?.start.offset ?? -1;
    const positions = slugs.get(base) || new Map<number, number>();
    if (!positions.has(offset)) positions.set(offset, positions.size);
    slugs.set(base, positions);
    const number = positions.get(offset) || 0;
    return React.createElement(tag, { id: anchor + '-' + base + (number ? '-' + number : '') }, children);
  };
  const components: Components = {
    h1: heading('h1'), h2: heading('h2'), h3: heading('h3'), h4: heading('h4'), h5: heading('h5'), h6: heading('h6'),
    a: ({node: _node, href, children, ...props}) => !href ? <span>{children}</span> : href.startsWith('#')
      ? <a {...props} href={href}>{children}</a>
      : <a {...props} href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
    table: ({node: _node, ...props}) => <div className="release-table-scroll" role="region" aria-label="Release notes table" tabIndex={0}><table {...props}/></div>,
    pre: ({children}) => <CopyableCode>{children}</CopyableCode>,
    img: ({src, alt}) => <ReleaseImage src={src} alt={alt}/>,
  };
  return <div className="release-markdown">
    <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={components} urlTransform={(url, key) => resolveReleaseMarkdownUrl(url, version, anchor, key === 'src')}>{markdown}</ReactMarkdown>
  </div>;
});
export default ReleaseMarkdown;

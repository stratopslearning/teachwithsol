'use client';

import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { withBasePath } from '@/lib/basePath';
import { cn } from '@/lib/utils';

/** Course-media paths (`/api/...`) need the deploy's basePath; https URLs pass through. */
export function resolveMediaUrl(url: string): string {
  return url.startsWith('/api/') ? withBasePath(url) : url;
}

/** `![alt](url "Figure 1.2  caption")` → captioned figure that opens full size. */
function Figure({ src, alt, title }: { src: string; alt: string; title?: string }) {
  const [open, setOpen] = useState(false);
  const m = title ? /^(Figure\s+[\d.]+)\s+([\s\S]*)$/.exec(title) : null;
  const url = resolveMediaUrl(src);
  return (
    <span className="not-prose my-8 block">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group block w-full overflow-hidden rounded-xl border border-rule/50 bg-surface-sunken/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        aria-label={`Enlarge: ${alt || title || 'figure'}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={alt}
          loading="lazy"
          className="mx-auto max-h-[30rem] w-auto max-w-full transition-transform duration-300 group-hover:scale-[1.01]"
        />
      </button>
      {title ? (
        <span className="mt-3 block text-sm leading-relaxed text-ink-muted">
          {m ? (
            <>
              <span className="font-medium text-ink">{m[1]}</span>
              <span className="mx-1.5 text-ink-faint">·</span>
              {m[2]}
            </>
          ) : (
            title
          )}
        </span>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[min(96vw,80rem)] p-3 sm:max-w-[min(96vw,80rem)]">
          <DialogTitle className="sr-only">{alt || title || 'Figure'}</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={alt} className="max-h-[85vh] w-full rounded-md object-contain" />
          {title ? <p className="px-1 text-sm text-ink-muted">{title}</p> : null}
        </DialogContent>
      </Dialog>
    </span>
  );
}

export function ChapterMarkdown({
  children,
  size = 'base',
  className,
}: {
  children: string;
  size?: 'sm' | 'base';
  className?: string;
}) {
  return (
    <div
      className={cn(
        'prose dark:prose-invert max-w-none',
        'prose-headings:font-display prose-headings:font-normal prose-headings:text-ink',
        'prose-p:text-ink prose-li:text-ink prose-strong:text-ink prose-a:text-brand',
        'prose-li:my-1 prose-ul:my-4 prose-ol:my-4 marker:text-ink-faint',
        size === 'base' ? 'prose-base prose-p:leading-[1.8]' : 'prose-sm prose-p:leading-relaxed',
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          img: ({ src, alt, title }) =>
            typeof src === 'string' && src ? (
              <Figure src={src} alt={alt ?? ''} title={title ?? undefined} />
            ) : null,
          // Images render as block figures; keep them out of <p> wrappers.
          p: ({ children: kids, node }) => {
            const onlyImage =
              node?.children?.length === 1 &&
              node.children[0].type === 'element' &&
              node.children[0].tagName === 'img';
            return onlyImage ? <>{kids}</> : <p>{kids}</p>;
          },
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

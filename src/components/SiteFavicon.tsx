import { useState } from 'react';
import { browser } from 'wxt/browser';

const placeholder = '/icons/site-placeholder.png';

function faviconSource(url: string): string {
  if (import.meta.env.FIREFOX) return placeholder;
  try {
    const page = new URL(url);
    if (!['http:', 'https:'].includes(page.protocol) || page.username || page.password)
      return placeholder;
    // This browser-provided virtual path is outside WXT's packaged asset list.
    const runtime = browser.runtime as { getURL(path: string): string };
    const source = new URL(runtime.getURL('/_favicon/'));
    source.searchParams.set('pageUrl', page.href);
    source.searchParams.set('size', '32');
    return source.href;
  } catch {
    return placeholder;
  }
}

/** Browser-local favicon only; Firefox and failed requests use the packaged PNG. */
export function SiteFavicon({ url, className }: { url: string; className?: string }) {
  const source = faviconSource(url);
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const src = failedSource === source ? placeholder : source;
  return (
    <picture className={className}>
      {src === placeholder && (
        <source media="(prefers-color-scheme: dark)" srcSet="/icons/site-placeholder-dark.png" />
      )}
      <img
        src={src}
        width={16}
        height={16}
        alt=""
        aria-hidden="true"
        draggable={false}
        onError={() => {
          if (src !== placeholder) setFailedSource(source);
        }}
      />
    </picture>
  );
}

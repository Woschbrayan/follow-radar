import { useEffect, useRef, useState } from 'react';

const ALLOWED = /^https:\/\/[\w.-]+\.(cdninstagram\.com|fbcdn\.net)\//;

/**
 * Instagram forbids other origins from embedding its photos directly. The extension has access to the
 * photo hosts, so it downloads each one when the row comes into view and falls back to the initial.
 */
export function Avatar({ url, name }: { url: string; name: string }) {
  const holder = useRef<HTMLSpanElement>(null);
  const [source, setSource] = useState('');

  useEffect(() => {
    const element = holder.current;
    if (!element || !ALLOWED.test(url)) return;
    const controller = new AbortController();
    let objectUrl = '';
    const observer = new IntersectionObserver(
      async ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        try {
          const response = await fetch(url, { credentials: 'omit', signal: controller.signal });
          if (!response.ok) return;
          const blob = await response.blob();
          if (controller.signal.aborted) return;
          objectUrl = URL.createObjectURL(blob);
          setSource(objectUrl);
        } catch {
          // Photo links expire; the initial stays in place.
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setSource('');
    };
  }, [url]);

  return (
    <span className="avatar" ref={holder} aria-hidden="true">
      {source ? <img src={source} alt="" /> : name.charAt(0).toUpperCase()}
    </span>
  );
}

import { memo, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import MessageTimestamp from '@/components/features/timeline/message-timestamp';
import type { ITimelineUserMessage } from '@/types/timeline';

const PENDING_FADE_DELAY_MS = 3000;

const openImageInNewTab = (src: string) => {
  const match = src.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    window.open(src, '_blank', 'noopener,noreferrer');
    return;
  }
  const [, mime, b64] = match;
  const bytes = atob(b64);
  const buf = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buf[i] = bytes.charCodeAt(i);
  const blobUrl = URL.createObjectURL(new Blob([buf], { type: mime }));
  window.open(blobUrl, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
};

interface IUserMessageItemProps {
  entry: ITimelineUserMessage;
}

const UserMessageItem = ({ entry }: IUserMessageItemProps) => {
  const t = useTranslations('timeline');
  const terminal = useTranslations('terminal');
  const [delayed, setDelayed] = useState(false);
  const [lastPending, setLastPending] = useState(entry.pending);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const textRef = useRef<HTMLParagraphElement | null>(null);

  if (lastPending !== entry.pending) {
    setLastPending(entry.pending);
    setDelayed(false);
  }

  useEffect(() => {
    if (!entry.pending) return;
    const timer = setTimeout(() => setDelayed(true), PENDING_FADE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [entry.pending]);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const check = () => setOverflowing(el.scrollHeight - el.clientHeight > 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [entry.text, expanded]);

  const fadingOut = entry.fadingOut === true;
  const faded = entry.pending && delayed && !entry.queueMessage;
  const images = entry.queuedPreviewImages ?? entry.images;
  const hasText = entry.text.length > 0;
  const clamp = !expanded;
  const showToggle = overflowing || expanded;

  return (
    <div className="animate-in fade-in duration-150 flex justify-end">
      <div
        className={cn(
          'bg-ui-blue/10 rounded-lg px-4 py-2.5 max-w-[85%] transition-opacity',
          fadingOut ? 'duration-200' : 'duration-500',
          fadingOut ? 'opacity-0' : faded && 'opacity-50',
        )}
      >
        {!!images?.length && (
          <div className={cn('flex flex-wrap gap-2', hasText && 'mb-2')}>
            {images.map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => openImageInNewTab(src)}
                className="cursor-zoom-in"
              >
                <img
                  src={src}
                  alt=""
                  className="max-h-[200px] w-auto rounded-md object-contain"
                  loading="lazy"
                />
              </button>
            ))}
          </div>
        )}
        {hasText && (
          <p
            ref={textRef}
            className={cn('text-sm whitespace-pre-wrap break-words', clamp && 'line-clamp-6')}
          >
            {entry.text}
          </p>
        )}
        {hasText && showToggle && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-xs mt-1.5 text-muted-foreground hover:underline"
          >
            {t(expanded ? 'collapseMessage' : 'expandMessage')}
          </button>
        )}
        {entry.pending && entry.deliveryState && (
          <p className="mt-1 text-xs text-muted-foreground" role="status">
            {terminal(entry.deliveryState === 'sending' ? 'inputSending'
              : entry.deliveryState === 'unconfirmed' ? 'inputUnconfirmed'
                : entry.deliveryState === 'failed' ? 'inputFailed' : 'inputQueued')}
          </p>
        )}
        <MessageTimestamp timestamp={entry.timestamp} className="text-right" />
      </div>
    </div>
  );
};

export default memo(UserMessageItem);

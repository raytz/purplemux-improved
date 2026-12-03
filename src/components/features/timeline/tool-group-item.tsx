import { useState, useMemo, memo } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import ToolCallItem from '@/components/features/timeline/tool-call-item';
import type { ITimelineToolCall, ITimelineToolResult } from '@/types/timeline';

interface IToolGroupItemProps {
  toolCalls: ITimelineToolCall[];
  toolResults: ITimelineToolResult[];
  execWrappers?: ITimelineToolCall[];
}

const getGroupDescriptionTags = (toolCalls: ITimelineToolCall[]): string[] => {
  const toolNames = new Set(toolCalls.map((tc) => tc.toolName));
  const tags: string[] = [];
  if (toolNames.has('Read') || toolNames.has('Grep') || toolNames.has('Glob')) {
    tags.push('codeSearched');
  }
  if (toolNames.has('Edit') || toolNames.has('Write')) {
    tags.push('codeEdited');
  }
  return tags;
};

const ToolGroupItem = ({ toolCalls, toolResults, execWrappers }: IToolGroupItemProps) => {
  const t = useTranslations('timeline');
  const hasPending = toolCalls.some((call) => call.status === 'pending')
    || !!execWrappers?.some((call) => call.status === 'pending');
  const [wasPending, setWasPending] = useState(hasPending);
  const [isExpanded, setIsExpanded] = useState(hasPending);
  const [showWrappers, setShowWrappers] = useState(false);

  const resultMap = useMemo(() => new Map(toolResults.map((r) => [r.toolUseId, r])), [toolResults]);
  if (hasPending !== wasPending) {
    setWasPending(hasPending);
    if (hasPending) setIsExpanded(true);
  }

  const headerText = (() => {
    if (hasPending) return t('commandsRunning', { count: toolCalls.length });
    const tags = getGroupDescriptionTags(toolCalls);
    const translatedTags = tags.map((tag) => t(tag));
    const suffix = translatedTags.length > 0 ? `, ${translatedTags.join(', ')}` : '';
    return `${t('commandsExecuted', { count: toolCalls.length })}${suffix}`;
  })();

  return (
    <div className="animate-in fade-in duration-150">
      <button
        aria-expanded={isExpanded}
        className="flex w-full items-center gap-1.5 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
        onClick={() => setIsExpanded((prev) => !prev)}
      >
        <ChevronRight
          size={14}
          className={cn(
            'shrink-0 transition-transform duration-150',
            isExpanded && 'rotate-90',
          )}
        />
        <span>{headerText}</span>
      </button>
      {isExpanded && (
        <div className="ml-[7px] mt-0.5 border-l border-border/40 pl-3">
          {toolCalls.map((call) => (
            <ToolCallItem
              key={call.id}
              entry={call}
              result={resultMap.get(call.toolUseId)}
            />
          ))}
          {execWrappers && (
            <details open={showWrappers}>
              <summary className="w-fit cursor-pointer text-xs text-muted-foreground"
                onClick={(event) => { event.preventDefault(); setShowWrappers((prev) => !prev); }}>
                {t('execWrapperDetails')}
              </summary>
              {showWrappers && execWrappers.map((call) => (
                <ToolCallItem key={call.id} entry={call} result={resultMap.get(call.toolUseId)} />
              ))}
            </details>
          )}
        </div>
      )}
    </div>
  );
};

export default memo(ToolGroupItem);

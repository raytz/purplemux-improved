import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import useTabStore from '@/hooks/use-tab-store';
import type { ITimelineAskUserQuestion } from '@/types/timeline';
import { canAnswerQuestions, QUESTION_FIELD_LIMIT, questionRow } from '@/lib/claude-question-fields';

interface IProps {
  entry: ITimelineAskUserQuestion;
  tabId?: string;
  agentSessionId?: string | null;
  onOpenTerminal?: () => void;
}

const post = async (url: string, body: object, signal: AbortSignal) => {
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 10_000);
  try {
    return await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: request.signal });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
};

const draftSchema = z.object({ selected: z.array(z.string()), text: z.string(), notes: z.string() });
type TDraft = z.infer<typeof draftSchema>;
const toRow = ({ selected, text, notes }: TDraft) => ({ answer: [...selected, text.trim()].filter(Boolean).join(', '), notes });
const formSchema = z.object({ drafts: z.array(draftSchema.transform(toRow).pipe(questionRow)).min(1).max(4) });

const inputClass = 'w-full rounded-md border bg-background px-3 py-2 text-sm';

const ClaudeQuestionForm = ({ entry, tabId, agentSessionId, onOpenTerminal }: IProps) => {
  const t = useTranslations();
  const workspaceId = useTabStore((state) => tabId && state.tabs[tabId]?.agentSessionId === agentSessionId
    ? state.tabs[tabId]?.workspaceId : undefined);
  const url = workspaceId && tabId && agentSessionId && entry.status === 'pending'
    ? `/api/claude/question?${new URLSearchParams({ workspaceId, tabId, agentSessionId, toolUseId: entry.toolUseId })}` : null;
  const supported = canAnswerQuestions(entry.questions);
  const activeRequest = useRef<AbortController | null>(null);
  const [connection, setConnection] = useState<'waiting' | 'ready' | 'unavailable'>('waiting');
  const [reconnect, setReconnect] = useState(0);
  const connected = connection === 'ready';
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [discussion, setDiscussion] = useState<string | null>(null);
  const { control, setValue, handleSubmit } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { drafts: entry.questions.map((question) => ({
      selected: [] as string[], text: question.defaultValue?.toString() ?? '', notes: '',
    })) },
  });
  const drafts = useWatch({ control, name: 'drafts' });
  const update = (index: number, patch: Partial<TDraft>) => setValue(`drafts.${index}`, { ...drafts[index], ...patch });
  const rows = drafts.map(toRow);

  useEffect(() => {
    if (!url || !supported || sent) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    let checking = false;
    const connect = async () => {
      clearTimeout(timer);
      if (checking || document.visibilityState === 'hidden') return;
      checking = true;
      const ok = await post(url, { action: 'connect' }, controller.signal).then((res) => res.ok, () => false);
      checking = false;
      if (controller.signal.aborted) return;
      setConnection(ok ? 'ready' : 'unavailable');
      if (!ok) timer = setTimeout(connect, Math.min(30_000, 1_000 * 2 ** Math.min(attempts++, 5)));
    };
    document.addEventListener('visibilitychange', connect);
    window.addEventListener('online', connect);
    void connect();
    return () => {
      clearTimeout(timer);
      controller.abort();
      document.removeEventListener('visibilitychange', connect);
      window.removeEventListener('online', connect);
    };
  }, [url, supported, sent, reconnect]);

  useEffect(() => () => activeRequest.current?.abort(), [url]);

  const send = async (body: { action: 'submit'; rows: z.output<typeof formSchema>['drafts'] }
    | { action: 'discuss'; text: string } | { action: 'terminal' }) => {
    if (activeRequest.current || !url) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setSending(true);
    try {
      const res = await post(url, body, controller.signal);
      if (controller.signal.aborted) return;
      if (body.action === 'terminal' && (res.ok || res.status === 409)) {
        setConnection('unavailable');
        onOpenTerminal?.();
      } else if (res.status === 409) {
        setConnection('unavailable');
        setReconnect((count) => count + 1);
      } else {
        if (!res.ok) throw new Error();
        setSent(true);
      }
    } catch {
      if (!controller.signal.aborted) toast.error(t('timeline.selectionFailed'));
    } finally {
      activeRequest.current = null;
      setSending(false);
    }
  };

  const pending = entry.status === 'pending';
  const editable = !!url && supported && connected && !sent && !sending;
  const result = entry.questionResult;
  return (
    <div className="space-y-4 rounded-lg border border-claude-active/20 bg-claude-active/5 px-4 py-3">
      {entry.title && <p className="font-semibold">{entry.title}</p>}
      <form className="space-y-4" onSubmit={handleSubmit(({ drafts: validated }) =>
        editable && send({ action: 'submit', rows: validated }))}>
        {entry.questions.map((question, index) => {
          const draft = drafts[index];
          const key = question.question;
          const answer = result && Object.hasOwn(result.answers, key) ? result.answers[key]
            : !result?.response && entry.questions.length === 1 ? entry.answer : undefined;
          const notes = result && Object.hasOwn(result.notes, key) ? result.notes[key] : undefined;
          return (
            <fieldset key={index} disabled={!editable} className="min-w-0 space-y-2">
              <legend className="mb-1 text-sm font-medium">
                {question.header && <span className="mr-2 text-claude-active">{question.header}</span>}{key}
              </legend>
              {question.description && <p className="text-sm text-muted-foreground">{question.description}</p>}
              {pending ? <>
                {question.options.map((option) => (
                  <label key={option.label} className="flex items-start gap-2 rounded-md border bg-background/40 p-2 text-sm">
                    <input type={question.multiSelect ? 'checkbox' : 'radio'} name={`${entry.toolUseId}-${index}`}
                      checked={draft.selected.includes(option.label)} onChange={(event) => {
                        if (!question.multiSelect) update(index, { selected: [option.label], text: '' });
                        else update(index, { selected: event.target.checked ? [...draft.selected, option.label]
                          : draft.selected.filter((label) => label !== option.label) });
                      }} />
                    <span className="min-w-0 break-words">{option.label}
                      {option.description && <span className="block text-xs text-muted-foreground">{option.description}</span>}
                      {option.preview && <span className="block whitespace-pre-wrap font-mono text-xs">{option.preview}</span>}
                    </span>
                  </label>
                ))}
                {question.kind === 'number' ? <label className="flex items-center gap-2">
                  <input className={inputClass} aria-label={key} type="number" min={question.min} max={question.max}
                    step={question.step && question.step > 0 ? question.step : 'any'} value={draft.text} onChange={(event) => update(index, { text: event.target.value })} />
                  {question.unit}
                </label> : <textarea className={inputClass} rows={1} maxLength={QUESTION_FIELD_LIMIT}
                  aria-label={`${key} · ${t('timeline.customAnswer')}`} placeholder={question.placeholder || t('timeline.customAnswer')}
                  value={draft.text} onChange={(event) => update(index, { text: event.target.value,
                    ...(!question.multiSelect && { selected: [] }) })} />}
                {question.options.length > 0 && <textarea className={inputClass} rows={1} maxLength={QUESTION_FIELD_LIMIT}
                  aria-label={`${key} · ${t('sidebar.notes')}`} placeholder={t('sidebar.notes')} value={draft.notes}
                  onChange={(event) => update(index, { notes: event.target.value })} />}
                {rows[index].answer.trim().length > QUESTION_FIELD_LIMIT && <p role="alert" className="text-xs text-destructive">
                  {t('timeline.answerTooLong', { limit: QUESTION_FIELD_LIMIT })}
                </p>}
              </> : entry.status === 'success' && <>
                {answer && <p className="whitespace-pre-wrap break-words text-sm">{answer}</p>}
                {notes && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{notes}</p>}
              </>}
            </fieldset>
          );
        })}
        {pending && connected && <Button size="sm" type="submit" disabled={!editable || !rows.every((row) => questionRow.safeParse(row).success)}>
          {t('timeline.submitAnswer')}
        </Button>}
      </form>
      {entry.status === 'success' && entry.questions.length > 1 && !result && entry.answer &&
        <p className="whitespace-pre-wrap break-words text-sm">{entry.answer}</p>}
      {result?.response && <p className="whitespace-pre-wrap break-words text-sm">{result.response}</p>}
      {entry.status === 'error' && <p className="whitespace-pre-wrap break-words text-sm">{entry.answer || t('timeline.requestCancelled')}</p>}
      {pending && !sent && <div className="flex flex-wrap items-center gap-2">
        {(!supported || connection === 'unavailable') && <p role="status" className="w-full text-xs text-muted-foreground">{t('timeline.permissionParseFailed')}</p>}
        {connected && (discussion === null ? <Button size="sm" variant="outline" onClick={() => setDiscussion('')}>
          {t('timeline.discussQuestions')}
        </Button> : <>
          <textarea className={inputClass} aria-label={t('timeline.discussQuestions')} placeholder={t('timeline.discussQuestions')}
            value={discussion} maxLength={QUESTION_FIELD_LIMIT} onChange={(event) => setDiscussion(event.target.value)} />
          <Button size="sm" variant="outline" disabled={!editable || !discussion.trim()} onClick={() => void send({ action: 'discuss', text: discussion })}>
            {t('mobile.send')}
          </Button>
        </>)}
        {onOpenTerminal && <Button size="sm" variant="ghost" disabled={sending}
          onClick={() => connected && url ? void send({ action: 'terminal' }) : onOpenTerminal()}>{t('terminal.checkTerminal')}</Button>}
      </div>}
      {pending && (sending || sent) && <p role="status" className="text-xs text-muted-foreground">{t(sent ? 'timeline.replySent' : 'common.loading')}</p>}
    </div>
  );
};

export default ClaudeQuestionForm;

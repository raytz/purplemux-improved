// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import TaskProgressItem from '@/components/features/timeline/task-progress-item';
import { parseCodexContent } from '@/lib/session-parser-codex';
import type { ITimelineTaskProgress } from '@/types/timeline';

const renderCard = (entry: ITimelineTaskProgress) => {
  const card = document.createElement('div');
  card.innerHTML = renderToStaticMarkup(createElement(TaskProgressItem, { entry }));
  return card;
};

describe('Codex plan snapshot headers', () => {
  it('renders progress from each recorded update in order', () => {
    const steps = ['定位问题', '修复显示', '验证结果'];
    const records = [0, 1, 3].map((completed) => JSON.stringify({
      type: 'response_item', payload: {
        type: 'function_call', name: 'update_plan', call_id: `plan-${completed}`,
        arguments: JSON.stringify({ plan: steps.map((step, index) => ({
          step, status: index < completed ? 'completed' : index === completed ? 'in_progress' : 'pending',
        })) }),
      },
    }));
    const snapshots = parseCodexContent(records.join('\n')).filter((entry) => entry.type === 'task-progress');
    const cards = snapshots.map(renderCard);
    expect(cards.map((card) => card.firstElementChild?.firstElementChild?.textContent)).toEqual([
      'Updated Plan · 0/3 complete', 'Updated Plan · 1/3 complete', 'Updated Plan · 3/3 complete',
    ]);
    expect(cards[0].textContent).toContain(steps.join(''));
  });

  it('renders an empty plan and keeps the heading specific to Codex', () => {
    const entry: ITimelineTaskProgress = {
      id: 'plan', type: 'task-progress', action: 'replace', timestamp: 0,
      source: 'codex-plan', taskId: '', status: 'pending', tasks: [],
    };
    expect(renderCard(entry).textContent).toContain('0/0 complete');
    expect(renderCard(entry).querySelector('h3')).toBeNull();
    expect(renderCard({ ...entry, source: 'claude-todo' }).textContent).not.toContain('Updated Plan');
  });
});

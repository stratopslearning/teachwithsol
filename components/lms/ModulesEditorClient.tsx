'use client';

import { apiFetch } from '@/lib/api/client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState, useTransition } from 'react';

import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Lock,
  Pencil,
  Plus,
  Trash2,
} from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { withBasePath } from '@/lib/basePath';
import { cn } from '@/lib/utils';
import { LocalDateTime } from '@/components/timezone/LocalDateTime';
import { confirmAction } from '@/components/feedback/ConfirmDialog';

type Item = {
  id: string;
  title: string;
  type: string;
  isHeader: boolean;
  published: boolean;
  lessonId?: string | null;
  quizId?: string | null;
  interactiveId?: string | null;
  chatbotId?: string | null;
  completionRequirement: {
    type: 'view' | 'submit' | 'score_at_least';
    minPercent?: number;
  } | null;
};

type ModuleRow = {
  id: string;
  title: string;
  position: number;
  published: boolean;
  unlockAt: string | null;
  prerequisiteModuleIds: string[];
  items: Item[];
};

function itemIcon(type: string, isHeader: boolean) {
  if (isHeader || type === 'HEADER') return FileText;
  if (type === 'LESSON') return BookOpen;
  return FileText;
}

function typeLabel(item: Item): string | null {
  if (item.isHeader) return null;
  if (item.type === 'LESSON') return 'Interactive lesson';
  if (item.type === 'QUIZ') return 'Quiz';
  if (item.type === 'INTERACTIVE') return 'Interactive';
  if (item.type === 'DISCUSSION' || item.type === 'TUTOR') return 'Discussion';
  return null;
}

type RequirementType = 'none' | 'view' | 'submit' | 'score_at_least';

/** What "done" means for an item, worded for its type. */
function requirementOptions(
  type: string,
  current?: RequirementType,
): Array<{ value: RequirementType; label: string }> {
  const submit =
    type === 'LESSON'
      ? 'Complete the chapter'
      : type === 'QUIZ'
        ? 'Submit the quiz'
        : type === 'DISCUSSION' || type === 'TUTOR'
          ? 'Take part'
          : type === 'INTERACTIVE'
            ? 'Complete the activity'
            : 'Submit';
  const opts: Array<{ value: RequirementType; label: string }> = [
    { value: 'none', label: 'Optional' },
    { value: 'view', label: 'Open it' },
    { value: 'submit', label: submit },
  ];
  if (type === 'QUIZ' || current === 'score_at_least') {
    opts.push({ value: 'score_at_least', label: 'Score at least 70%' });
  }
  return opts;
}

function reqLabel(item: Item): string | null {
  const r = item.completionRequirement;
  if (!r) return null;
  if (r.type === 'view') return 'Open it';
  if (r.type === 'submit') {
    return requirementOptions(item.type).find((o) => o.value === 'submit')?.label ?? 'Submit';
  }
  if (r.type === 'score_at_least') {
    return `Score ≥ ${r.minPercent ?? 70}%`;
  }
  return null;
}

function itemHref(courseId: string, item: Item): string | null {
  if (item.lessonId) {
    return withBasePath(
      `/dashboard/professor/courses/${courseId}/lessons/${item.lessonId}?as=student`,
    );
  }
  if (item.quizId) {
    return withBasePath(`/dashboard/professor/quiz/${item.quizId}`);
  }
  if (item.interactiveId) {
    return withBasePath(
      `/dashboard/professor/interactive/${item.interactiveId}`,
    );
  }
  return null;
}

function IconTip({
  label,
  children,
}: {
  label: string;
  children: React.ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

export function ModulesEditorClient({
  courseId,
  initialModules,
  studentPreview = false,
}: {
  courseId: string;
  initialModules: ModuleRow[];
  /** Faculty “Student view” — hide unpublished, show lock/prereq chrome. */
  studentPreview?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [allCollapsed, setAllCollapsed] = useState(false);
  /** Inline rename: which module/item is being edited and its draft title. */
  const [editing, setEditing] = useState<{
    moduleId: string;
    itemId?: string;
    value: string;
  } | null>(null);
  /** Enter/Escape already handled this edit; ignore the blur that follows. */
  const renameDone = useRef(false);

  async function patch(url: string, body: Record<string, unknown>) {
    const res = await apiFetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error ?? 'Update failed');
    }
  }

  async function saveRename() {
    if (!editing || renameDone.current) return;
    renameDone.current = true;
    const value = editing.value.trim();
    if (!value || value === titleOf(editing)) {
      if (!value) setError('Title cannot be empty');
      setEditing(null);
      return;
    }
    setError(null);
    const base = `/api/lms/courses/${courseId}/modules/${editing.moduleId}`;
    try {
      await patch(
        editing.itemId ? `${base}/items/${editing.itemId}` : base,
        { title: value },
      );
      setEditing(null);
      startTransition(() => router.refresh());
    } catch (err) {
      renameDone.current = false;
      setError(err instanceof Error ? err.message : 'Rename failed');
    }
  }

  /** Swap with a neighbour, then renumber every sibling so positions are distinct. */
  async function move(
    list: Array<{ id: string; position?: number }>,
    index: number,
    dir: -1 | 1,
    urlFor: (id: string) => string,
  ) {
    const target = index + dir;
    if (target < 0 || target >= list.length) return;
    const order = list.map((x) => x.id);
    [order[index], order[target]] = [order[target], order[index]];
    setError(null);
    try {
      for (let i = 0; i < order.length; i++) {
        await patch(urlFor(order[i]), { position: i });
      }
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reorder failed');
    }
  }

  function titleOf(e: { moduleId: string; itemId?: string }): string | undefined {
    const mod = initialModules.find((x) => x.id === e.moduleId);
    return e.itemId ? mod?.items.find((i) => i.id === e.itemId)?.title : mod?.title;
  }

  function startRename(next: { moduleId: string; itemId?: string; value: string }) {
    renameDone.current = false;
    setEditing(next);
  }

  function renameInput(label: string) {
    if (!editing) return null;
    return (
      <Input
        autoFocus
        aria-label={label}
        value={editing.value}
        onChange={(e) => setEditing({ ...editing, value: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void saveRename();
          if (e.key === 'Escape') {
            renameDone.current = true;
            setEditing(null);
          }
        }}
        onBlur={() => void saveRename()}
        className="h-8 text-sm"
      />
    );
  }

  const titleById = useMemo(() => {
    const m = new Map<string, string>();
    for (const mod of initialModules) m.set(mod.id, mod.title);
    return m;
  }, [initialModules]);

  const visibleModules = studentPreview
    ? initialModules
        .filter((m) => m.published)
        .map((m) => ({
          ...m,
          items: m.items.filter((i) => i.published || i.isHeader),
        }))
    : initialModules;

  async function createModule() {
    setError(null);
    const res = await apiFetch(`/api/lms/courses/${courseId}/modules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: title.trim() || 'New module' }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? 'Failed to create module');
      return;
    }
    setTitle('');
    startTransition(() => router.refresh());
  }

  async function togglePublish(moduleId: string, published: boolean) {
    const next = !published;
    if (next) {
      const ok = await confirmAction(
        'Publish this module and release its assignments to students?',
      );
      if (!ok) return;
    }
    setError(null);
    const res = await apiFetch(`/api/lms/courses/${courseId}/modules/${moduleId}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ published: next }),
      },
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? 'Failed to update module');
      return;
    }
    startTransition(() => router.refresh());
  }

  async function publishAll() {
    const unpublished = initialModules.filter((m) => !m.published);
    if (unpublished.length === 0) return;
    const ok = await confirmAction(
      `Publish ${unpublished.length} module${unpublished.length === 1 ? '' : 's'} and release their assignments to students?`,
    );
    if (!ok) return;
    setError(null);
    for (const m of unpublished) {
      const res = await apiFetch(`/api/lms/courses/${courseId}/modules/${m.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ published: true }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? 'Publish all failed');
        return;
      }
    }
    startTransition(() => router.refresh());
  }

  async function toggleItemPublish(
    moduleId: string,
    itemId: string,
    published: boolean,
  ) {
    setError(null);
    const res = await apiFetch(`/api/lms/courses/${courseId}/modules/${moduleId}/items/${itemId}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ published: !published }),
      },
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? 'Failed to update item');
      return;
    }
    startTransition(() => router.refresh());
  }

  async function addHeader(moduleId: string) {
    setError(null);
    const res = await apiFetch(`/api/lms/courses/${courseId}/modules/${moduleId}/items`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Text header',
          type: 'HEADER',
          isHeader: true,
        }),
      },
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? 'Failed to add header');
      return;
    }
    startTransition(() => router.refresh());
  }

  async function removeModule(moduleId: string, moduleTitle: string) {
    if (
      !await confirmAction(
        `Delete module “${moduleTitle}”? Its items will be removed from the course modules list.`,
      )
    ) {
      return;
    }
    setError(null);
    const res = await apiFetch(`/api/lms/courses/${courseId}/modules/${moduleId}`,
      { method: 'DELETE' },
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? 'Failed to delete module');
      return;
    }
    startTransition(() => router.refresh());
  }

  async function removeItem(
    moduleId: string,
    itemId: string,
    itemTitle: string,
  ) {
    if (
      !await confirmAction(
        `Remove “${itemTitle}” from this module? The linked assignment is not deleted.`,
      )
    ) {
      return;
    }
    setError(null);
    const res = await apiFetch(`/api/lms/courses/${courseId}/modules/${moduleId}/items/${itemId}`,
      { method: 'DELETE' },
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? 'Failed to remove item');
      return;
    }
    startTransition(() => router.refresh());
  }

  async function setRequirement(
    moduleId: string,
    itemId: string,
    type: 'view' | 'submit' | 'score_at_least' | 'none',
  ) {
    setError(null);
    const res = await apiFetch(`/api/lms/courses/${courseId}/modules/${moduleId}/items/${itemId}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          completionRequirement:
            type === 'none'
              ? null
              : type === 'score_at_least'
                ? { type, minPercent: 70 }
                : { type },
        }),
      },
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? 'Failed to update requirement');
      return;
    }
    startTransition(() => router.refresh());
  }

  function toggleCollapse(id: string) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function collapseAll() {
    const next = !allCollapsed;
    setAllCollapsed(next);
    const map: Record<string, boolean> = {};
    for (const m of visibleModules) map[m.id] = next;
    setCollapsed(map);
  }

  return (
    <div className="space-y-4">
      {!studentPreview ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={collapseAll}
              disabled={visibleModules.length === 0}
            >
              {allCollapsed ? 'Expand all' : 'Collapse all'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pending || initialModules.every((m) => m.published)}
              onClick={() => void publishAll()}
              title="Publish every module and release its assignments"
            >
              Publish all
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Module name"
              className="h-9 w-44"
            />
            <Button
              size="sm"
              disabled={pending}
              onClick={() => void createModule()}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Module
            </Button>
          </div>
        </div>
      ) : null}

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {visibleModules.length === 0 ? (
        <div className="rounded-lg border border-rule/70 bg-surface px-5 py-10 text-center text-sm text-ink-muted">
          {studentPreview
            ? 'No published modules yet.'
            : 'No modules yet. Add a module or build smart modules from Authoring.'}
        </div>
      ) : (
        <ul className="space-y-3">
          {visibleModules.map((m, moduleIndex) => {
            const isCollapsed = collapsed[m.id] ?? false;
            const prereqNames = (m.prerequisiteModuleIds ?? [])
              .map((id) => titleById.get(id))
              .filter(Boolean) as string[];
            const requiredCount = m.items.filter(
              (i) => !i.isHeader && i.completionRequirement,
            ).length;

            return (
              <li
                key={m.id}
                className="overflow-hidden rounded-md border border-rule/80 bg-surface"
              >
                <div className="flex items-center gap-2 bg-muted/40 px-3 py-2.5">
                  <IconTip label={isCollapsed ? 'Expand module' : 'Collapse module'}>
                    <button
                      type="button"
                      className="rounded p-0.5 text-ink-muted hover:text-ink"
                      onClick={() => toggleCollapse(m.id)}
                      aria-label={isCollapsed ? 'Expand' : 'Collapse'}
                    >
                      {isCollapsed ? (
                        <ChevronRight className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </button>
                  </IconTip>
                  <div className="min-w-0 flex-1">
                    {editing?.moduleId === m.id && !editing.itemId ? (
                      renameInput('Module title')
                    ) : (
                      <div className="truncate text-sm font-semibold text-ink">
                        {m.title}
                      </div>
                    )}
                    <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-muted">
                      {prereqNames.length > 0 ? (
                        <span>Prerequisites: {prereqNames.join(', ')}</span>
                      ) : null}
                      {requiredCount > 0 ? (
                        <span>Complete all items</span>
                      ) : null}
                      {m.unlockAt ? (
                        <span>
                          Unlocks <LocalDateTime value={m.unlockAt} dateOnly />
                        </span>
                      ) : null}
                    </div>
                  </div>
                  {!studentPreview ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <IconTip label="Rename module">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0"
                          disabled={pending}
                          onClick={() => startRename({ moduleId: m.id, value: m.title })}
                          aria-label={`Rename ${m.title}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      </IconTip>
                      <IconTip label="Move module up">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0"
                          disabled={pending || moduleIndex === 0}
                          onClick={() =>
                            void move(initialModules, moduleIndex, -1, (id) =>
                              `/api/lms/courses/${courseId}/modules/${id}`,
                            )
                          }
                          aria-label={`Move ${m.title} up`}
                        >
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                      </IconTip>
                      <IconTip label="Move module down">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0"
                          disabled={pending || moduleIndex === initialModules.length - 1}
                          onClick={() =>
                            void move(initialModules, moduleIndex, 1, (id) =>
                              `/api/lms/courses/${courseId}/modules/${id}`,
                            )
                          }
                          aria-label={`Move ${m.title} down`}
                        >
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                      </IconTip>
                      <IconTip
                        label={
                          m.published
                            ? 'Unpublish module (assignments stay released)'
                            : 'Publish module and release its assignments'
                        }
                      >
                        <button
                          type="button"
                          className={cn(
                            'rounded p-1',
                            m.published
                              ? 'text-success'
                              : 'text-ink-faint hover:text-ink-muted',
                          )}
                          disabled={pending}
                          aria-label={
                            m.published
                              ? 'Unpublish module'
                              : 'Publish module and release assignments'
                          }
                          onClick={() => void togglePublish(m.id, m.published)}
                        >
                          <Check className="h-4 w-4" />
                        </button>
                      </IconTip>
                      <IconTip label="Add text header">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0"
                          disabled={pending}
                          onClick={() => void addHeader(m.id)}
                          aria-label="Add text header"
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      </IconTip>
                      <IconTip label="Delete module">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-ink-muted hover:text-destructive"
                          disabled={pending}
                          onClick={() => void removeModule(m.id, m.title)}
                          aria-label="Delete module"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </IconTip>
                    </div>
                  ) : m.published ? (
                    <Check className="h-4 w-4 shrink-0 text-success" />
                  ) : (
                    <Lock className="h-4 w-4 shrink-0 text-ink-faint" />
                  )}
                </div>

                {!isCollapsed ? (
                  <ul className="divide-y divide-rule/50">
                    {m.items.length === 0 ? (
                      <li className="px-4 py-3 text-sm text-ink-muted">
                        No items in this module
                      </li>
                    ) : (
                      m.items.map((item, itemIndex) => {
                        const Icon = itemIcon(item.type, item.isHeader);
                        const label = reqLabel(item);
                        const kind = typeLabel(item);
                        const href = studentPreview
                          ? itemHref(courseId, item)
                          : item.lessonId
                            ? itemHref(courseId, item)
                            : null;
                        return (
                          <li
                            key={item.id}
                            className={cn(
                              'flex items-center gap-2 px-3 py-2.5 text-sm',
                              item.isHeader && 'bg-muted/20 font-medium',
                            )}
                          >
                            <Icon className="h-4 w-4 shrink-0 text-ink-muted" />
                            <div className="min-w-0 flex-1">
                              {editing?.itemId === item.id ? (
                                renameInput('Item title')
                              ) : (
                              <div className="truncate text-ink">
                                {href ? (
                                  <Link
                                    href={href}
                                    className="text-brand hover:underline"
                                  >
                                    {item.title}
                                  </Link>
                                ) : (
                                  item.title
                                )}
                                {!studentPreview &&
                                !item.isHeader &&
                                !item.published ? (
                                  <span className="ml-1 text-ink-faint">
                                    (draft)
                                  </span>
                                ) : null}
                              </div>
                              )}
                              {kind || label ? (
                                <div className="text-xs text-ink-muted">
                                  {[kind, label].filter(Boolean).join(' · ')}
                                </div>
                              ) : null}
                            </div>
                            {!studentPreview && !item.isHeader ? (
                              <Select
                                value={item.completionRequirement?.type ?? 'none'}
                                onValueChange={(v) =>
                                  void setRequirement(m.id, item.id, v as RequirementType)
                                }
                              >
                                <SelectTrigger
                                  size="sm"
                                  aria-label={`Completion requirement for ${item.title}`}
                                  className="h-8 w-[11.5rem] shrink-0 text-xs"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent align="end">
                                  {requirementOptions(item.type, item.completionRequirement?.type).map((o) => (
                                    <SelectItem key={o.value} value={o.value} className="text-xs">
                                      {o.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : null}
                            {!studentPreview && !item.isHeader ? (
                              <IconTip
                                label={
                                  item.published
                                    ? 'Hide from student modules (does not unrelease assignment)'
                                    : 'Show in student modules only (does not release assignment)'
                                }
                              >
                                <button
                                  type="button"
                                  className={cn(
                                    'shrink-0 rounded p-1',
                                    item.published
                                      ? 'text-success'
                                      : 'text-ink-faint hover:text-ink-muted',
                                  )}
                                  disabled={pending}
                                  aria-label={
                                    item.published
                                      ? 'Unpublish module item'
                                      : 'Publish module item'
                                  }
                                  onClick={() =>
                                    void toggleItemPublish(
                                      m.id,
                                      item.id,
                                      item.published,
                                    )
                                  }
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                              </IconTip>
                            ) : null}
                            {!studentPreview ? (
                              <div className="flex shrink-0 items-center">
                                <IconTip label="Rename in module">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 w-8 p-0"
                                    disabled={pending}
                                    onClick={() =>
                                      startRename({
                                        moduleId: m.id,
                                        itemId: item.id,
                                        value: item.title,
                                      })
                                    }
                                    aria-label={`Rename ${item.title}`}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                </IconTip>
                                <IconTip label="Move up">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 w-8 p-0"
                                    disabled={pending || itemIndex === 0}
                                    onClick={() =>
                                      void move(m.items, itemIndex, -1, (id) =>
                                        `/api/lms/courses/${courseId}/modules/${m.id}/items/${id}`,
                                      )
                                    }
                                    aria-label={`Move ${item.title} up`}
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </Button>
                                </IconTip>
                                <IconTip label="Move down">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 w-8 p-0"
                                    disabled={pending || itemIndex === m.items.length - 1}
                                    onClick={() =>
                                      void move(m.items, itemIndex, 1, (id) =>
                                        `/api/lms/courses/${courseId}/modules/${m.id}/items/${id}`,
                                      )
                                    }
                                    aria-label={`Move ${item.title} down`}
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </Button>
                                </IconTip>
                              </div>
                            ) : null}
                            {!studentPreview ? (
                              <IconTip label="Remove from module">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 w-8 p-0 text-ink-muted hover:text-destructive"
                                  disabled={pending}
                                  onClick={() =>
                                    void removeItem(m.id, item.id, item.title)
                                  }
                                  aria-label={`Remove ${item.title}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </IconTip>
                            ) : null}
                          </li>
                        );
                      })
                    )}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

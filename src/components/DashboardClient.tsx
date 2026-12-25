"use client";

import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FolderKanban, CreditCard, Sparkles, CircleDashed, CheckCircle2, AlarmClock, SearchX, GripVertical } from "lucide-react";
import ProjectCard from "@/components/ProjectCard";
import ProjectListToolbar from "./ProjectListToolbar";
import ErrorBanner from "./ErrorBanner";
import { useTranslation } from "./LanguageProvider";
import { reorderProjects } from "@/actions/projects";
import type { ProjectStats } from "@/lib/services/projectStats";
import {
  DEFAULT_PROJECT_LIST_QUERY,
  filterProjects,
  isProjectListFiltered,
  parseProjectListQuery,
  projectListQueryString,
  sortProjects,
  type ProjectListQuery,
} from "@/lib/projectListFilter";

interface Props {
  user: any;
  projects: any[];
  stats?: Record<string, ProjectStats>;
}

const parseUrl = (search: string) => parseProjectListQuery(Object.fromEntries(new URLSearchParams(search)));

// replaceState reaches useSearchParams a render late, so driving the search box from it drops
// keystrokes. Render from local state, and adopt a URL only when it isn't one of this
// component's pending writes (a link to "/", router.replace, history traversal).
function useUrlBackedProjectListQuery() {
  const url = useSearchParams().toString();
  const [query, setQuery] = useState(() => parseUrl(url));
  const [seenUrl, setSeenUrl] = useState(url);
  const [pendingUrls, setPendingUrls] = useState<string[]>([]);

  if (url !== seenUrl) {
    setSeenUrl(url);
    const pendingIndex = pendingUrls.indexOf(url);
    if (pendingIndex >= 0) {
      setPendingUrls(pendingUrls.slice(pendingIndex + 1));
    } else {
      setPendingUrls([]);
      setQuery(parseUrl(url));
    }
  }

  function changeQuery(next: ProjectListQuery) {
    const search = projectListQueryString(next, window.location.search);
    setQuery(next);
    setPendingUrls((urls) => [...urls, search.replace(/^\?/, "")]);
    window.history.replaceState(null, "", `${window.location.pathname}${search}${window.location.hash}`);
  }

  return [query, changeQuery] as const;
}

function canAdminDashboardProject(project: any, currentUserId: string | undefined): boolean {
  const member = project.members?.find((m: { userId: string; role: string }) => m.userId === currentUserId);
  const role = member?.role || (currentUserId && project.userId === currentUserId ? "OWNER" : null);
  return !role || role === "OWNER" || role === "ADMIN";
}

export default function DashboardClient({ user, projects, stats }: Props) {
  const { t, locale } = useTranslation();
  const currentUserId = user?.userId || user?.id;
  const [query, changeQuery] = useUrlBackedProjectListQuery();
  const [projectList, setProjectList] = useState(projects);
  const [prevProjects, setPrevProjects] = useState(projects);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const draggedIdRef = useRef<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [reorderError, setReorderError] = useState("");

  if (projects !== prevProjects) {
    setPrevProjects(projects);
    setProjectList(projects);
  }

  const filtered = isProjectListFiltered(query);
  const visibleProjects = useMemo(
    () => sortProjects(filterProjects(projectList, query, currentUserId), query.sort, stats, locale),
    [projectList, query, currentUserId, stats, locale]
  );

  const manualSortActive = query.sort === "manual";
  const reorderEnabled = manualSortActive && !filtered && visibleProjects.length > 1;

  async function commitReorder(nextOrdered: any[]) {
    const updates = nextOrdered
      .map((project, index) => ({ project, rank: index + 1 }))
      .filter(({ project }) => canAdminDashboardProject(project, currentUserId))
      .map(({ project, rank }) => ({ id: project.id, rank }));

    if (updates.length === 0) return;

    const previous = projectList;
    const rankById = new Map(updates.map((u) => [u.id, u.rank]));
    setReorderError("");
    setProjectList((current) =>
      current.map((project) =>
        rankById.has(project.id) ? { ...project, rank: rankById.get(project.id) } : project
      )
    );

    try {
      const res = await reorderProjects(updates);
      if (!res.success) {
        setProjectList(previous);
        setReorderError(res.error || t("dashboard.reorderFailed"));
      }
    } catch {
      setProjectList(previous);
      setReorderError(t("dashboard.reorderFailed"));
    }
  }

  function moveProject(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || toIndex >= visibleProjects.length) return;
    const next = [...visibleProjects];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    void commitReorder(next);
  }

  const totalCards = projectList.reduce((acc, p) => acc + (stats?.[p.id]?.total ?? p._count?.cards ?? 0), 0);
  const workspaceTotals = stats
    ? projectList.reduce(
        (acc, p) => ({
          open: acc.open + (stats[p.id]?.open ?? 0),
          done: acc.done + (stats[p.id]?.done ?? 0),
          overdue: acc.overdue + (stats[p.id]?.overdue ?? 0),
        }),
        { open: 0, done: 0, overdue: 0 }
      )
    : null;

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8">
      {/* Banner & Stats */}
      <div className="rounded-3xl bg-gradient-to-r from-indigo-100 via-purple-50 to-slate-100 dark:from-indigo-900/40 dark:via-purple-900/20 dark:to-slate-900 border border-indigo-200 dark:border-indigo-500/20 p-8 mb-8 shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-12 -translate-y-12 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 text-xs font-semibold uppercase tracking-wider mb-2">
              <Sparkles className="h-4 w-4" />
              <span>{t("dashboard.tagline")}</span>
            </div>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {t("dashboard.welcome")}, {user?.name || t("dashboard.defaultUser")} 👋
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-xl">
              {t("dashboard.subheading")}
            </p>
          </div>

          {/* Quick Stats Grid */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 xl:shrink-0 gap-x-4 gap-y-4 bg-white/90 dark:bg-slate-900/80 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
            <div className="flex items-center gap-3 px-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                <FolderKanban className="h-5 w-5" />
              </div>
              <div>
                <span className="block font-extrabold text-xl text-slate-900 dark:text-white">
                  {projects.length}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                  {t("dashboard.projects")}
                </span>
              </div>
            </div>


            <div className="flex items-center gap-3 px-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400">
                <CreditCard className="h-5 w-5" />
              </div>
              <div>
                <span className="block font-extrabold text-xl text-slate-900 dark:text-white">
                  {totalCards}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                  {t("dashboard.cards")}
                </span>
              </div>
            </div>

            {workspaceTotals && (
              <>
                <div className="flex items-center gap-3 px-3" data-testid="workspace-open">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                    <CircleDashed className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="block font-extrabold text-xl text-slate-900 dark:text-white">{workspaceTotals.open}</span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                      {t("dashboard.openCards")}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3 px-3" data-testid="workspace-done">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="block font-extrabold text-xl text-slate-900 dark:text-white">{workspaceTotals.done}</span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                      {t("dashboard.doneCards")}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3 px-3" data-testid="workspace-overdue">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-red-600 dark:text-red-400">
                    <AlarmClock className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="block font-extrabold text-xl text-slate-900 dark:text-white">{workspaceTotals.overdue}</span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                      {t("dashboard.overdueCards")}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Projects Section Header */}
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <span>{t("dashboard.activeProjects")}</span>
          <span
            className="rounded-full bg-slate-200 dark:bg-slate-800 px-2.5 py-0.5 text-xs text-slate-700 dark:text-slate-400"
            aria-live="polite"
            data-testid="project-count"
          >
            {filtered
              ? t("dashboard.filteredCount", { shown: visibleProjects.length, total: projects.length })
              : projects.length}
          </span>
        </h2>
      </div>

      {projectList.length > 0 && <ProjectListToolbar query={query} onChange={changeQuery} />}

      {manualSortActive && projectList.length > 1 && (
        <div
          className="mb-4 flex items-center gap-2 rounded-xl border border-indigo-200 dark:border-indigo-500/25 bg-indigo-50/70 dark:bg-indigo-950/30 px-3.5 py-2 text-xs text-indigo-700 dark:text-indigo-300"
          data-testid="manual-order-hint"
        >
          <GripVertical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{filtered ? t("dashboard.manualOrderFilteredHint") : t("dashboard.manualOrderHint")}</span>
        </div>
      )}

      {reorderError && (
        <div className="mb-4">
          <ErrorBanner message={reorderError} />
        </div>
      )}

      {/* Projects Grid */}
      {visibleProjects.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {visibleProjects.map((project, index) => {
            const canReorder = reorderEnabled && canAdminDashboardProject(project, currentUserId);
            return (
              <ProjectCard
                key={project.id}
                project={project as any}
                stats={stats?.[project.id]}
                currentUserId={currentUserId}
                manualSortActive={manualSortActive}
                canReorder={canReorder}
                isDragging={draggedId === project.id}
                isDragOver={dragOverId === project.id && draggedId !== project.id}
                canMoveEarlier={canReorder && index > 0}
                canMoveLater={canReorder && index < visibleProjects.length - 1}
                onDragStart={() => {
                  if (!canReorder) return;
                  draggedIdRef.current = project.id;
                  setDraggedId(project.id);
                }}
                onDragOver={(e) => {
                  const activeDragId = draggedIdRef.current;
                  if (!canReorder || !activeDragId) return;
                  e.preventDefault();
                  if (dragOverId !== project.id) setDragOverId(project.id);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const activeDragId = draggedIdRef.current;
                  draggedIdRef.current = null;
                  setDraggedId(null);
                  setDragOverId(null);
                  if (!canReorder || !activeDragId || activeDragId === project.id) {
                    return;
                  }
                  const fromIndex = visibleProjects.findIndex((p) => p.id === activeDragId);
                  if (fromIndex >= 0) {
                    moveProject(fromIndex, index);
                  }
                }}
                onDragEnd={() => {
                  draggedIdRef.current = null;
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                onMoveEarlier={() => moveProject(index, index - 1)}
                onMoveLater={() => moveProject(index, index + 1)}
              />
            );
          })}
        </div>
      ) : projectList.length > 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 dark:border-slate-800 bg-white/50 dark:bg-slate-900/30 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 mb-4">
            <SearchX className="h-6 w-6" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">{t("dashboard.noMatchingProjects")}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
            {t("dashboard.noMatchingProjectsSub")}
          </p>
          <button
            type="button"
            onClick={() => changeQuery({ ...DEFAULT_PROJECT_LIST_QUERY, sort: query.sort })}
            className="mt-4 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950"
          >
            {t("dashboard.clearFilters")}
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 dark:border-slate-800 bg-white/50 dark:bg-slate-900/30 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 mb-4">
            <FolderKanban className="h-6 w-6" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">{t("dashboard.noActiveProjects")}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
            {t("dashboard.noActiveProjectsSub")}
          </p>
        </div>
      )}
    </main>
  );
}

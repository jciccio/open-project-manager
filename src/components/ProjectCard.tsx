"use client";

import Link from "next/link";
import { FolderKanban, Layers, CreditCard, Trash2, ArrowRight, Archive, ArchiveRestore, Pencil, Globe, Lock, Wrench, GripVertical, ArrowUp, ArrowDown } from "lucide-react";
import { deleteProject, archiveProject, unarchiveProject } from "@/actions/projects";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "./LanguageProvider";
import { formatDate } from "@/lib/formatDate";
import { useHydrated } from "@/lib/useHydrated";
import EditProjectModal from "./EditProjectModal";
import ErrorBanner from "./ErrorBanner";
import type { ProjectStats } from "@/lib/services/projectStats";

interface Props {
  project: {
    id: string;
    userId?: string;
    name: string;
    description: string | null;
    color: string;
    visibility?: string;
    status?: string;
    statusNote?: string | null;
    rank?: number | null;
    members?: Array<{ userId: string; role: string }>;
    isArchived?: boolean;
    createdAt: Date;
    _count: {
      cards: number;
      columns: number;
    };
  };
  stats?: ProjectStats;
  currentUserId?: string;
  onDeleteSuccess?: () => void;
  manualSortActive?: boolean;
  canReorder?: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  canMoveEarlier?: boolean;
  canMoveLater?: boolean;
  onDragStart?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
  onMoveEarlier?: () => void;
  onMoveLater?: () => void;
}

export default function ProjectCard({
  project,
  stats,
  currentUserId,
  onDeleteSuccess,
  manualSortActive,
  canReorder,
  isDragging,
  isDragOver,
  canMoveEarlier,
  canMoveLater,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onMoveEarlier,
  onMoveLater,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [error, setError] = useState("");
  const { t, locale } = useTranslation();
  const hydrated = useHydrated();
  const router = useRouter();

  async function handleArchiveToggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setLoading(true);
    setError("");

    try {
      const res = project.isArchived
        ? await unarchiveProject(project.id)
        : await archiveProject(project.id);

      if (res.success) {
        if (onDeleteSuccess) {
          onDeleteSuccess();
        } else {
          router.refresh();
        }
      } else {
        setError(res.error || t("projectCard.failedToUpdate"));
      }
    } catch {
      setError(t("projectCard.failedToUpdate"));
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm(t("projectCard.confirmDelete", { name: project.name }))) {
      return;
    }

    setLoading(true);
    setError("");
    try {
      const res = await deleteProject(project.id);
      if (res.success) {
        if (onDeleteSuccess) {
          onDeleteSuccess();
        } else {
          router.refresh();
        }
      } else {
        setError(res.error || t("projectCard.failedToDelete"));
      }
    } catch {
      setError(t("projectCard.failedToDelete"));
    } finally {
      setLoading(false);
    }
  }

  const userMember = project.members?.find((m) => m.userId === currentUserId);
  const userRole = userMember?.role || (project.userId === currentUserId ? "OWNER" : null);
  const canEdit = !userRole || userRole === "OWNER" || userRole === "ADMIN";
  const canDelete = !userRole || userRole === "OWNER";

  return (
    <div
      draggable={canReorder || undefined}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      data-testid={`project-card-${project.id}`}
      className={`group relative flex flex-col justify-between rounded-2xl bg-white dark:bg-slate-900 border p-6 shadow-sm hover:shadow-md transition-all ${
        isDragOver
          ? "border-indigo-500 ring-2 ring-indigo-500/40"
          : "border-slate-200 dark:border-slate-800"
      } ${isDragging ? "opacity-60" : ""} ${canReorder ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      {/* Accent Bar */}
      <div
        className="absolute top-0 left-0 right-0 h-1.5 rounded-t-2xl opacity-90 group-hover:opacity-100 transition-opacity"
        style={{ backgroundColor: project.color || "#6366f1" }}
      />

      <div>
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl p-2 text-white shadow-xs"
              style={{ backgroundColor: `${project.color}25`, border: `1px solid ${project.color}50` }}
            >
              <FolderKanban className="h-5 w-5" style={{ color: project.color }} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                {manualSortActive && project.rank !== null && project.rank !== undefined && (
                  <span
                    className="rounded-md bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 border border-indigo-500/20"
                    data-testid="project-rank-badge"
                  >
                    {t("dashboard.rankBadge", { rank: project.rank })}
                  </span>
                )}
                <h3 className="font-bold text-base text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors">
                  {project.name}
                </h3>
                {userRole && (
                  <span className="rounded-md bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                    {userRole}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                    project.visibility === "INTERNAL"
                      ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                      : "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20"
                  }`}
                  title={project.visibility === "INTERNAL" ? t("projectCard.internalProject") : t("projectCard.privateProject")}
                >
                  {project.visibility === "INTERNAL" ? (
                    <Globe className="h-2.5 w-2.5" />
                  ) : (
                    <Lock className="h-2.5 w-2.5" />
                  )}
                  <span>{project.visibility === "INTERNAL" ? t("projectCard.internal") : t("projectCard.private")}</span>
                </span>
                {project.isArchived && (
                  <span className="rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 border border-amber-500/20">
                    {t("projectCard.archivedBadge")}
                  </span>
                )}
                {!project.isArchived && project.status === "MAINTENANCE" && (
                  <span
                    className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 border border-amber-500/25"
                    title={project.statusNote || t("projectCard.maintenanceTooltip")}
                    data-testid="maintenance-badge"
                  >
                    <Wrench className="h-2.5 w-2.5" aria-hidden="true" />
                    <span>{t("projectCard.maintenanceBadge")}</span>
                  </span>
                )}
              </div>
              {!project.isArchived && project.status === "MAINTENANCE" && project.statusNote && (
                <p
                  className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 line-clamp-1"
                  title={project.statusNote}
                  data-testid="maintenance-status-note"
                >
                  {project.statusNote}
                </p>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t("projectCard.created")} {hydrated ? formatDate(project.createdAt, locale) : null}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {canReorder && (
              <>
                <span
                  className="rounded-lg p-1.5 text-slate-400 cursor-grab"
                  title={t("dashboard.dragHandle")}
                  aria-hidden="true"
                >
                  <GripVertical className="h-4 w-4" />
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onMoveEarlier?.();
                  }}
                  disabled={!canMoveEarlier}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 disabled:opacity-30 transition-colors"
                  aria-label={`${t("dashboard.moveEarlier")}: ${project.name}`}
                  title={t("dashboard.moveEarlier")}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onMoveLater?.();
                  }}
                  disabled={!canMoveLater}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 disabled:opacity-30 transition-colors"
                  aria-label={`${t("dashboard.moveLater")}: ${project.name}`}
                  title={t("dashboard.moveLater")}
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            {canEdit && (
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsEditOpen(true);
                }}
                disabled={loading}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                title={t("projectCard.editTooltip") || "Edit project"}
              >
                <Pencil className="h-4 w-4" />
              </button>
            )}
            {canEdit && (
              <button
                onClick={handleArchiveToggle}
                disabled={loading}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                title={project.isArchived ? t("projectCard.restoreTooltip") : t("projectCard.archiveTooltip")}
              >
                {project.isArchived ? (
                  <ArchiveRestore className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                ) : (
                  <Archive className="h-4 w-4" />
                )}
              </button>
            )}
            {canDelete && (
              <button
                onClick={handleDelete}
                disabled={loading}
                className="rounded-lg p-2 text-slate-400 hover:bg-red-500/10 hover:text-red-500 transition-colors"
                title={t("projectCard.deleteTooltip")}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <p className="mt-4 text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
          {project.description || t("projectCard.noDescription")}
        </p>

        {stats && (
          <div className="mt-4" data-testid="project-stats">
            {stats.total === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">{t("projectCard.noCardsYet")}</p>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {t("projectCard.percentComplete", { percent: stats.percentComplete ?? 0 })}
                  </span>
                  <span className="text-slate-600 dark:text-slate-400">
                    {t("projectCard.openCount", { count: stats.open })} · {t("projectCard.doneCount", { count: stats.done })}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={t("projectCard.percentComplete", { percent: stats.percentComplete ?? 0 })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={stats.percentComplete ?? 0}
                  className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                >
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${stats.percentComplete ?? 0}%` }} />
                </div>
                {stats.overdue > 0 && (
                  <span className="mt-2 inline-flex rounded-md bg-red-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400 border border-red-500/20">
                    {t("projectCard.overdueCount", { count: stats.overdue })}
                  </span>
                )}
              </>
            )}
          </div>
        )}

        {error && <div className="mt-3"><ErrorBanner message={error} /></div>}
      </div>

      <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
        <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
            <span>{project._count?.columns || 0} {t("projectCard.columns")}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <CreditCard className="h-3.5 w-3.5 text-purple-500 dark:text-purple-400" />
            <span>{stats ? stats.total : project._count?.cards || 0} {t("projectCard.cards")}</span>
          </div>
        </div>

        <Link
          href={`/projects/${project.id}`}
          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 dark:hover:text-indigo-300 group-hover:translate-x-0.5 transition-transform"
        >
          <span>{t("projectCard.openBoard")}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {isEditOpen && (
        <EditProjectModal
          project={project}
          onClose={() => setIsEditOpen(false)}
          onUpdateSuccess={() => {
            if (onDeleteSuccess) {
              onDeleteSuccess();
            } else {
              router.refresh();
            }
          }}
        />
      )}
    </div>
  );
}

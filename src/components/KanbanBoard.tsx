"use client";

import { useState, useEffect, useCallback, useDeferredValue, useMemo, useRef } from "react";
import {
  Plus,
  ArrowLeft,
  Search,
  Filter,
  Archive,
  ArchiveRestore,
  Kanban as KanbanIcon,
  List as ListIcon,
  BarChart3,
  Calendar as CalendarIcon,
  Bookmark,
  BookmarkPlus,
  Trash2,
  Tag,
  Pencil,
  ListTree,
  Users,
  Lock,
  Globe,
  Webhook,
  Wrench,
  X,
} from "lucide-react";
import Link from "next/link";
import KanbanColumn from "./KanbanColumn";
import CardDetailModal from "./CardDetailModal";
import { Modal, ModalHeader, ModalBody, ModalFooter, ModalCloseButton, ModalDismissButton } from "./Modal";
import EditProjectModal from "./EditProjectModal";
import ProjectMembersModal from "./ProjectMembersModal";
import WebhookManagerModal from "./WebhookManagerModal";
import ListView from "./views/ListView";
import AnalyticsView from "./views/AnalyticsView";
import CalendarView from "./views/CalendarView";
import ErrorBanner from "./ErrorBanner";
import { priorityLabel } from "@/lib/priority";

import { createColumn, reorderColumns } from "@/actions/columns";
import { getCardByProjectAndParam, moveCard, reorderCards } from "@/actions/cards";
import { unarchiveProject } from "@/actions/projects";
import { createSavedView, deleteSavedView } from "@/actions/views";
import { useRouter } from "next/navigation";
import { useTranslation } from "./LanguageProvider";
import { COLUMN_GROUPS, DEFAULT_COLUMN_GROUP, isClosedColumn, type ColumnGroup } from "@/lib/columnGroups";
import { filterCards, findCardByParam } from "@/lib/cardFilter";

interface Props {
  project: any;
  initialCardParam?: string;
  initialCard?: any;
}

type ViewMode = "kanban" | "list" | "analytics" | "calendar";

export default function KanbanBoard({ project, initialCardParam, initialCard }: Props) {
  const [viewMode, setViewMode] = useState<ViewMode>("kanban");
  const [standaloneCard, setStandaloneCard] = useState<any | null>(initialCard || null);
  const [activeCardId, setActiveCardId] = useState<string | null>(() => {
    if (initialCard) return initialCard.id;
    const allCards = project.columns.flatMap((col: any) => col.cards || []);
    const initialParam =
      initialCardParam ||
      (typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("card") ||
          new URLSearchParams(window.location.search).get("cardId")
        : null);
    const found = findCardByParam(allCards, initialParam, project.key);
    return found ? found.id : null;
  });

  const [missingCardParam, setMissingCardParam] = useState<string | null>(() => {
    if (!initialCardParam || initialCard) return null;
    const allCards = project.columns.flatMap((col: any) => col.cards || []);
    return findCardByParam(allCards, initialCardParam, project.key) ? null : initialCardParam;
  });

  const deepLinkKey = initialCardParam ? `param:${initialCardParam}` : null;
  const prevDeepLinkKeyRef = useRef<string | null>(deepLinkKey);
  const handledDeepLinkRef = useRef<string | null>(deepLinkKey);
  const openCardRequestRef = useRef(0);

  useEffect(() => {
    const prevKey = prevDeepLinkKeyRef.current;
    prevDeepLinkKeyRef.current = deepLinkKey;

    if (!deepLinkKey) {
      if (prevKey !== null) {
        handledDeepLinkRef.current = null;
      }
      return;
    }
    if (deepLinkKey === handledDeepLinkRef.current) {
      return;
    }
    handledDeepLinkRef.current = deepLinkKey;
    if (initialCard) {
      setMissingCardParam(null);
      setStandaloneCard(initialCard);
      setActiveCardId(initialCard.id);
      return;
    }
    if (initialCardParam) {
      const allCards = project.columns.flatMap((col: any) => col.cards || []);
      const found = findCardByParam(allCards, initialCardParam, project.key);
      if (found) {
        setMissingCardParam(null);
        setActiveCardId(found.id);
      } else {
        setMissingCardParam(initialCardParam);
      }
    }
  }, [deepLinkKey, initialCard, initialCardParam, project.columns, project.key]);

  function openCardWithUrl(cardId: string, cardNumber?: number | null) {
    setMissingCardParam(null);
    setActiveCardId(cardId);
    if (typeof window !== "undefined") {
      const param = project.key && cardNumber ? `${project.key}-${cardNumber}` : cardId;
      handledDeepLinkRef.current = `param:${param}`;
      const url = new URL(window.location.href);
      url.searchParams.set("card", param);
      window.history.replaceState({}, "", url.pathname + url.search);
    }
  }

  async function handleOpenCard(cardId: string) {
    const requestId = ++openCardRequestRef.current;
    const allCards = project.columns.flatMap((col: any) => col.cards || []);
    const localCard =
      allCards.find((c: any) => c.id === cardId) || (standaloneCard?.id === cardId ? standaloneCard : null);
    if (localCard) {
      openCardWithUrl(localCard.id, localCard.number);
      return;
    }

    try {
      const res = await getCardByProjectAndParam(project.id, cardId);
      if (openCardRequestRef.current !== requestId) return;
      if (res.success && res.data) {
        setStandaloneCard(res.data);
        openCardWithUrl(res.data.id, res.data.number);
      } else {
        setMissingCardParam(cardId);
      }
    } catch {
      if (openCardRequestRef.current !== requestId) return;
      setMissingCardParam(cardId);
    }
  }

  function handleCloseCard() {
    openCardRequestRef.current += 1;
    setActiveCardId(null);
    setStandaloneCard(null);
    if (typeof window !== "undefined" && (window.location.search.includes("card") || window.location.search.includes("cardId"))) {
      const url = new URL(window.location.href);
      const closingParam = url.searchParams.get("card") || url.searchParams.get("cardId");
      if (closingParam) {
        handledDeepLinkRef.current = `param:${closingParam}`;
      }
      url.searchParams.delete("card");
      url.searchParams.delete("cardId");
      window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
    }
  }

  const [newColumnName, setNewColumnName] = useState("");
  const [newColumnGroup, setNewColumnGroup] = useState<ColumnGroup>(DEFAULT_COLUMN_GROUP);
  const [isAddingColumn, setIsAddingColumn] = useState(false);
  const [loadingCol, setLoadingCol] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [expandedClosedColumnIds, setExpandedClosedColumnIds] = useState<ReadonlySet<string>>(new Set());
  const [priorityFilter, setPriorityFilter] = useState<string>("ALL");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [hideSubtasks, setHideSubtasks] = useState(false);

  // Saved Views State
  const [savedViews, setSavedViews] = useState<any[]>(project.savedViews || []);
  const [selectedViewId, setSelectedViewId] = useState<string>("all");
  const [isSavingView, setIsSavingView] = useState(false);
  const [newViewName, setNewViewName] = useState("");
  const [newViewIsDefault, setNewViewIsDefault] = useState(false);
  const [savingViewLoading, setSavingViewLoading] = useState(false);
  const [isEditProjectOpen, setIsEditProjectOpen] = useState(false);
  const [isMembersModalOpen, setIsMembersModalOpen] = useState(false);
  const [isWebhooksModalOpen, setIsWebhooksModalOpen] = useState(false);
  const [boardError, setBoardError] = useState("");

  const { t } = useTranslation();

  function reportResult(res: { success: boolean; error?: string }) {
    setBoardError(res.success ? "" : res.error || t("kanban.actionFailed"));
    return res.success;
  }
  const router = useRouter();

  const applySavedView = useCallback((view: any) => {
    setSelectedViewId(view.id);
    try {
      const filters = typeof view.filterJson === "string" ? JSON.parse(view.filterJson) : view.filterJson;
      if (filters.query !== undefined) setSearchQuery(filters.query);

      if (filters.priority !== undefined) {
        const validPriorities = ["ALL", "NONE", "LOW", "MEDIUM", "HIGH", "URGENT"];
        setPriorityFilter(validPriorities.includes(filters.priority) ? filters.priority : "ALL");
      }

      if (filters.typeId !== undefined) {
        const isValidType =
          filters.typeId === "ALL" ||
          filters.typeId === "NONE" ||
          (project.cardTypes && project.cardTypes.some((ct: any) => ct.id === filters.typeId));
        setTypeFilter(isValidType ? filters.typeId : "ALL");
      }

      if (filters.hideSubtasks !== undefined) setHideSubtasks(Boolean(filters.hideSubtasks));
      if (filters.viewMode && ["kanban", "list", "analytics", "calendar"].includes(filters.viewMode)) {
        setViewMode(filters.viewMode);
      }
    } catch (e) {
      console.error("Failed to parse filterJson:", e);
    }
  }, []);

  // Apply default saved view on initial load if present
  useEffect(() => {
    if (project.savedViews && project.savedViews.length > 0) {
      const defaultView = project.savedViews.find((v: any) => v.isDefault);
      if (defaultView) {
        applySavedView(defaultView);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  function handleSelectView(viewId: string) {
    if (viewId === "all") {
      setSelectedViewId("all");
      setSearchQuery("");
      setPriorityFilter("ALL");
      setTypeFilter("ALL");
      setHideSubtasks(false);
      return;
    }
    const target = savedViews.find((v) => v.id === viewId);
    if (target) {
      applySavedView(target);
    }
  }

  async function handleSaveView(e: React.FormEvent) {
    e.preventDefault();
    if (!newViewName.trim()) return;

    setSavingViewLoading(true);
    const filterConfig = {
      query: searchQuery,
      priority: priorityFilter,
      typeId: typeFilter,
      hideSubtasks,
      viewMode,
    };

    const res = await createSavedView(project.id, {
      name: newViewName.trim(),
      filterJson: JSON.stringify(filterConfig),
      isDefault: newViewIsDefault,
    });
    setSavingViewLoading(false);

    if (reportResult(res) && res.data) {
      let updated = [...savedViews];
      if (newViewIsDefault) {
        updated = updated.map((v) => ({ ...v, isDefault: false }));
      }
      updated.push(res.data);
      setSavedViews(updated);
      setSelectedViewId(res.data.id);
      setIsSavingView(false);
      setNewViewName("");
      setNewViewIsDefault(false);
    }
  }

  async function handleDeleteView(viewId: string, e: React.MouseEvent) {
    e.stopPropagation();
    const target = savedViews.find((v) => v.id === viewId);
    if (!target) return;
    if (!window.confirm(t("savedViews.confirmDelete", { name: target.name }))) return;

    const res = await deleteSavedView(viewId);
    if (reportResult(res)) {
      setSavedViews((prev) => prev.filter((v) => v.id !== viewId));
      if (selectedViewId === viewId) {
        handleSelectView("all");
      }
    }
  }

  async function handleAddColumn(e: React.FormEvent) {
    e.preventDefault();
    if (!newColumnName.trim()) return;

    setLoadingCol(true);
    const res = await createColumn(project.id, newColumnName.trim(), { group: newColumnGroup });
    setLoadingCol(false);

    if (reportResult(res)) {
      setNewColumnName("");
      setNewColumnGroup(DEFAULT_COLUMN_GROUP);
      setIsAddingColumn(false);
      router.refresh();
    }
  }

  async function handleRestore() {
    setRestoring(true);
    const res = await unarchiveProject(project.id);
    setRestoring(false);
    if (reportResult(res)) {
      router.push("/");
      router.refresh();
    }
  }

  async function handleMoveColumn(columnId: string, direction: "left" | "right") {
    const currentIndex = project.columns.findIndex((c: any) => c.id === columnId);
    if (currentIndex === -1) return;
    const targetIndex = direction === "left" ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= project.columns.length) return;

    const newColumns = [...project.columns];
    const [movedColumn] = newColumns.splice(currentIndex, 1);
    newColumns.splice(targetIndex, 0, movedColumn);

    const orderedIds = newColumns.map((c: any) => c.id);
    const res = await reorderColumns(project.id, orderedIds);
    if (reportResult(res)) {
      router.refresh();
    }
  }

  function handleDragStartCard(e: React.DragEvent, cardId: string, sourceColumnId: string) {
    e.dataTransfer.setData("text/plain", JSON.stringify({ cardId, sourceColumnId }));
  }

  async function handleDropCard(
    e: React.DragEvent,
    targetColumnId: string,
    targetCardId?: string,
    position?: "before" | "after"
  ) {
    const rawData = e.dataTransfer.getData("text/plain");
    if (!rawData) return;

    try {
      const { cardId, sourceColumnId } = JSON.parse(rawData);

      const sourceCol = project.columns.find((c: any) => c.id === sourceColumnId);
      const targetCol = project.columns.find((c: any) => c.id === targetColumnId);
      if (!sourceCol || !targetCol) return;

      const card = sourceCol.cards?.find((c: any) => c.id === cardId);
      if (!card) return;

      // If dropped onto itself in the same column, do nothing
      if (sourceColumnId === targetColumnId && targetCardId === cardId) {
        return;
      }

      const ORDER_GAP = 10000;

      if (sourceColumnId === targetColumnId) {
        const currentCards = [...(targetCol.cards || [])];
        const currentIndex = currentCards.findIndex((c: any) => c.id === cardId);
        if (currentIndex === -1) return;

        const [movedCard] = currentCards.splice(currentIndex, 1);

        if (targetCardId) {
          const targetIndex = currentCards.findIndex((c: any) => c.id === targetCardId);
          if (targetIndex !== -1) {
            const insertIndex = position === "after" ? targetIndex + 1 : targetIndex;
            currentCards.splice(insertIndex, 0, movedCard);
          } else {
            currentCards.push(movedCard);
          }
        } else {
          currentCards.push(movedCard);
        }

        const reorderItems = currentCards.map((c: any, index: number) => ({
          id: c.id,
          order: (index + 1) * ORDER_GAP,
          columnId: targetColumnId,
        }));

        const res = await reorderCards(reorderItems);
        if (reportResult(res)) {
          router.refresh();
        }
      } else {
        const targetCards = [...(targetCol.cards || [])];
        const movedCard = { ...card, columnId: targetColumnId };

        if (targetCardId) {
          const targetIndex = targetCards.findIndex((c: any) => c.id === targetCardId);
          if (targetIndex !== -1) {
            const insertIndex = position === "after" ? targetIndex + 1 : targetIndex;
            targetCards.splice(insertIndex, 0, movedCard);
          } else {
            targetCards.push(movedCard);
          }
        } else {
          targetCards.push(movedCard);
        }

        const reorderItems = targetCards.map((c: any, index: number) => ({
          id: c.id,
          order: (index + 1) * ORDER_GAP,
          columnId: targetColumnId,
        }));

        const res = await reorderCards(reorderItems);
        if (reportResult(res)) {
          router.refresh();
        }
      }
    } catch (err) {
      console.error("Drop card error:", err);
      setBoardError(t("kanban.actionFailed"));
    }
  }

  const activeCard = activeCardId
    ? project.columns
        .flatMap((col: any) => col.cards || [])
        .find((c: any) => c.id === activeCardId) ||
      (initialCard && initialCard.id === activeCardId ? initialCard : null) ||
      (standaloneCard && standaloneCard.id === activeCardId ? standaloneCard : null)
    : null;

  // Filter cards by search, priority, type & subtask visibility for Kanban view
  const columnsWithFilteredCards = useMemo(
    () =>
      project.columns.map((col: any) => ({
        ...col,
        cards: filterCards(col.cards || [], {
          searchQuery: deferredSearchQuery,
          priorityFilter,
          typeFilter,
          hideSubtasks,
          projectKey: project.key,
        }),
      })),
    [project.columns, deferredSearchQuery, priorityFilter, typeFilter, hideSubtasks, project.key]
  );

  const isFiltering = deferredSearchQuery.trim() !== "" || priorityFilter !== "ALL" || typeFilter !== "ALL";

  const matchingCardsCount = useMemo(() => {
    if (viewMode === "kanban") {
      return columnsWithFilteredCards.reduce((acc: number, col: any) => acc + (col.cards?.length || 0), 0);
    }
    const allCards = project.columns.flatMap((col: any) => col.cards || []);
    return filterCards(allCards, {
      searchQuery: deferredSearchQuery,
      priorityFilter,
      typeFilter,
      projectKey: project.key,
    }).length;
  }, [viewMode, columnsWithFilteredCards, project.columns, deferredSearchQuery, priorityFilter, typeFilter, project.key]);

  function toggleClosedColumn(columnId: string) {
    setExpandedClosedColumnIds((current) => {
      const next = new Set(current);
      if (!next.delete(columnId)) next.add(columnId);
      return next;
    });
  }

  return (
    <main tabIndex={-1} className="flex flex-col flex-1 min-h-0 overflow-hidden bg-slate-100/70 dark:bg-slate-950 focus:outline-none">
      {/* Archived Banner */}
      {project.isArchived && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-6 py-2 flex items-center justify-between text-xs text-amber-800 dark:text-amber-300 shrink-0">
          <div className="flex items-center gap-2 font-medium">
            <Archive className="h-4 w-4 text-amber-500" />
            <span>{t("kanban.archivedBanner")}</span>
          </div>
          <button
            onClick={handleRestore}
            disabled={restoring}
            className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors shadow-xs"
          >
            <ArchiveRestore className="h-3.5 w-3.5" />
            <span>{restoring ? t("kanban.restoring") : t("kanban.restoreButton")}</span>
          </button>
        </div>
      )}

      {/* Maintenance Banner */}
      {!project.isArchived && project.status === "MAINTENANCE" && (
        <div
          className="bg-amber-500/10 border-b border-amber-500/25 px-6 py-2 flex items-center justify-between text-xs text-amber-800 dark:text-amber-300 shrink-0"
          data-testid="maintenance-banner"
        >
          <div className="flex items-center gap-2 font-medium">
            <Wrench className="h-4 w-4 text-amber-500 shrink-0" aria-hidden="true" />
            <span>
              {t("kanban.maintenanceBanner")}
              {project.statusNote ? ` — ${project.statusNote}` : ""}
            </span>
          </div>
        </div>
      )}

      {missingCardParam && (
        <div
          role="status"
          className="mx-6 mt-3 flex items-center justify-between gap-3 rounded-lg border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300 shrink-0"
        >
          <span>{t("kanban.cardNotFound", { card: missingCardParam })}</span>
          <button
            type="button"
            onClick={() => {
              setMissingCardParam(null);
              if (typeof window !== "undefined") {
                const url = new URL(window.location.href);
                url.searchParams.delete("card");
                url.searchParams.delete("cardId");
                window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
              }
            }}
            aria-label={t("cardModal.close")}
            className="rounded p-1 hover:bg-amber-200/60 dark:hover:bg-amber-500/20 transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {boardError && (
        <div className="px-6 pt-3 shrink-0">
          <ErrorBanner id="board-error" message={boardError} />
        </div>
      )}

      {/* Board Top Header & View Mode Switcher */}
      <div className="glass-panel border-b border-slate-200 dark:border-slate-800 px-6 py-4 shrink-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href={project.isArchived ? "/archived" : "/"}
              className="rounded-xl bg-slate-200/80 dark:bg-slate-800/80 p-2 text-slate-600 dark:text-slate-400 hover:bg-slate-300 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-colors"
              title={project.isArchived ? t("kanban.backToArchived") : t("kanban.backToProjects")}
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>

            <div>
              <div className="flex items-center gap-2.5">
                <span
                  className="h-3.5 w-3.5 rounded-full shrink-0"
                  style={{ backgroundColor: project.color || "#6366f1" }}
                />
                <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                  {project.name}
                </h1>
                <button
                  onClick={() => setIsEditProjectOpen(true)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                  title={t("projectCard.editTooltip") || "Edit project"}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                    project.visibility === "INTERNAL"
                      ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                      : "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20"
                  }`}
                  title={project.visibility === "INTERNAL" ? t("kanban.internalProject") : t("kanban.privateProject")}
                >
                  {project.visibility === "INTERNAL" ? (
                    <Globe className="h-2.5 w-2.5" />
                  ) : (
                    <Lock className="h-2.5 w-2.5" />
                  )}
                  <span>{project.visibility === "INTERNAL" ? t("kanban.internal") : t("kanban.private")}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsMembersModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800/80 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors"
                  title={t("kanban.manageMembers")}
                >
                  <Users className="h-3.5 w-3.5 text-indigo-500" />
                  <span>{t("kanban.members")}</span>
                  {project.members && project.members.length > 0 && (
                    <span className="rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 px-1.5 py-0.5 text-[10px] font-bold">
                      {project.members.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsWebhooksModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800/80 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors"
                  title={t("kanban.manageWebhooks")}
                >
                  <Webhook className="h-3.5 w-3.5 text-indigo-500" />
                  <span>{t("kanban.webhooks")}</span>
                </button>
                {project.members && project.members.length > 0 && (
                  <div
                    className="flex -space-x-1.5 overflow-hidden items-center cursor-pointer"
                    onClick={() => setIsMembersModalOpen(true)}
                    title={t("kanban.viewMembers")}
                  >
                    {project.members.slice(0, 4).map((m: any) => {
                      const initial = (m.user?.name || m.user?.email || "?")[0].toUpperCase();
                      return (
                        <div
                          key={m.id || m.userId}
                          className="inline-flex h-6 w-6 rounded-full ring-2 ring-white dark:ring-slate-900 bg-indigo-600 text-white font-bold text-[10px] items-center justify-center shadow-xs"
                          title={`${m.user?.name || m.user?.email} (${m.role})`}
                        >
                          {initial}
                        </div>
                      );
                    })}
                    {project.members.length > 4 && (
                      <span className="inline-flex h-6 w-6 rounded-full ring-2 ring-white dark:ring-slate-900 bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold text-[10px] items-center justify-center">
                        +{project.members.length - 4}
                      </span>
                    )}
                  </div>
                )}
                {project.isArchived && (
                  <span className="rounded-md bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 border border-amber-500/20">
                    {t("projectCard.archivedBadge")}
                  </span>
                )}
                {!project.isArchived && project.status === "MAINTENANCE" && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 border border-amber-500/25">
                    <Wrench className="h-2.5 w-2.5" aria-hidden="true" />
                    <span>{t("projectCard.maintenanceBadge")}</span>
                  </span>
                )}
              </div>
              {project.description && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{project.description}</p>
              )}
            </div>
          </div>

          {/* View Mode Navigation Tabs & Filters */}
          <div className="flex items-center gap-3 flex-wrap">
            {/* View Mode Tab Switcher */}
            <div className="flex items-center rounded-xl bg-slate-200/80 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 p-1">
              <button
                onClick={() => setViewMode("kanban")}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  viewMode === "kanban"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <KanbanIcon className="h-3.5 w-3.5" />
                <span>{t("views.kanban")}</span>
              </button>

              <button
                onClick={() => setViewMode("list")}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  viewMode === "list"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <ListIcon className="h-3.5 w-3.5" />
                <span>{t("views.list")}</span>
              </button>

              <button
                onClick={() => setViewMode("analytics")}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  viewMode === "analytics"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>{t("views.analytics")}</span>
              </button>

              <button
                onClick={() => setViewMode("calendar")}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  viewMode === "calendar"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                <span>{t("views.calendar")}</span>
              </button>
            </div>

            {/* Saved Views, Search, Priority & Type Filters */}
            <div
              className={`flex items-center gap-3 flex-wrap ${
                viewMode === "analytics" ? "invisible pointer-events-none select-none" : ""
              }`}
              aria-hidden={viewMode === "analytics" ? true : undefined}
            >
              {/* Saved Views Selector */}
              <div className="flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs">
                <Bookmark className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
                <select
                  value={selectedViewId}
                  onChange={(e) => handleSelectView(e.target.value)}
                  className="bg-transparent text-slate-900 dark:text-white focus:outline-none rounded focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer max-w-[140px] truncate"
                >
                  <option value="all">{t("savedViews.allCards")}</option>
                  {savedViews.map((view) => (
                    <option key={view.id} value={view.id}>
                      {view.name} {view.isDefault ? "★" : ""}
                    </option>
                  ))}
                </select>

                {selectedViewId !== "all" && (
                  <button
                    type="button"
                    onClick={(e) => handleDeleteView(selectedViewId, e)}
                    className="text-slate-400 hover:text-rose-500 transition-colors p-0.5"
                    title={t("savedViews.deleteViewTooltip")}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>

              {/* Save View Button */}
              <button
                type="button"
                onClick={() => setIsSavingView(true)}
                className="flex items-center gap-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/60 px-2.5 py-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors"
                title={t("savedViews.saveCurrentView")}
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("savedViews.save")}</span>
              </button>

              <div className="relative flex items-center">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder={t("kanban.searchPlaceholder")}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-36 rounded-lg bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
                />
                {isFiltering && (
                  <span role="status" className="ml-2 text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {matchingCardsCount === 1
                      ? t("kanban.matchingCard", { count: matchingCardsCount })
                      : t("kanban.matchingCards", { count: matchingCardsCount })}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs">
                <Filter className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="bg-transparent text-slate-900 dark:text-white focus:outline-none rounded focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
                >
                  <option value="ALL">{t("kanban.allPriorities")}</option>
                  <option value="NONE">{t("cardModal.priorityNone")}</option>
                  <option value="LOW">{t("cardModal.priorityLow")}</option>
                  <option value="MEDIUM">{t("cardModal.priorityMedium")}</option>
                  <option value="HIGH">{t("cardModal.priorityHigh")}</option>
                  <option value="URGENT">{t("cardModal.priorityUrgent")}</option>
                </select>
              </div>

              {project.cardTypes && project.cardTypes.length > 0 && (
                <div className="flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs">
                  <Tag className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="bg-transparent text-slate-900 dark:text-white focus:outline-none rounded focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer max-w-[110px]"
                  >
                    <option value="ALL">{t("kanban.allTypes")}</option>
                    <option value="NONE">{t("kanban.noTypeFilter")}</option>
                    {project.cardTypes.map((ct: any) => (
                      <option key={ct.id} value={ct.id}>
                        {ct.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Hide / Show Subtasks Filter Button */}
              <button
                type="button"
                onClick={() => setHideSubtasks(!hideSubtasks)}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-all ${
                  hideSubtasks
                    ? "bg-indigo-50 dark:bg-indigo-500/20 border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300"
                    : "bg-white dark:bg-slate-800/80 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
                title={hideSubtasks ? t("kanban.subtasksHiddenTooltip") : t("kanban.hideSubtasksTooltip")}
              >
                <ListTree className="h-3.5 w-3.5" />
                <span>{hideSubtasks ? t("kanban.subtasksHidden") : t("kanban.hideSubtasks")}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Dynamic View Mode Content Body */}
      <div className="flex-1 overflow-auto">
        {viewMode === "kanban" && (
          <div className="p-6 flex items-start gap-5 overflow-x-auto min-h-full">
            {columnsWithFilteredCards.map((column: any, index: number) => (
              <KanbanColumn
                key={column.id}
                column={column}
                onCardClick={(card) => handleOpenCard(card.id)}
                onRefresh={() => router.refresh()}
                onDragStartCard={handleDragStartCard}
                onDropCard={handleDropCard}
                canMoveLeft={index > 0}
                canMoveRight={index < columnsWithFilteredCards.length - 1}
                onMoveLeft={() => handleMoveColumn(column.id, "left")}
                onMoveRight={() => handleMoveColumn(column.id, "right")}
                collapsed={isClosedColumn(column) && !isFiltering && !expandedClosedColumnIds.has(column.id)}
                onToggleCollapsed={
                  isClosedColumn(column) && !isFiltering ? () => toggleClosedColumn(column.id) : undefined
                }
                isFiltered={isFiltering && (project.columns.find((c: any) => c.id === column.id)?.cards?.length || 0) > 0}
                members={project.members}
              />
            ))}

            {/* Add Column Button / Form */}
            {isAddingColumn ? (
              <form
                onSubmit={handleAddColumn}
                className="w-80 shrink-0 rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 p-4 space-y-3 shadow-lg"
              >
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">{t("kanban.addColumnTitle")}</h4>
                <input
                  type="text"
                  placeholder={t("kanban.columnNamePlaceholder")}
                  value={newColumnName}
                  onChange={(e) => setNewColumnName(e.target.value)}
                  className="w-full rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
                  autoFocus
                />
                <select
                  aria-label={t("kanban.columnGroup")}
                  value={newColumnGroup}
                  onChange={(e) => setNewColumnGroup(e.target.value as ColumnGroup)}
                  className="w-full rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                >
                  {COLUMN_GROUPS.map((group) => (
                    <option key={group} value={group}>
                      {t(`kanban.columnGroups.${group}`)}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingColumn(false)}
                    className="rounded-lg px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    {t("kanban.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={loadingCol}
                    className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {t("kanban.create")}
                  </button>
                </div>
              </form>
            ) : (
              <button
                onClick={() => setIsAddingColumn(true)}
                className="flex h-32 w-80 shrink-0 items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 dark:border-slate-800/80 bg-white/50 dark:bg-slate-900/30 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:border-indigo-500/40 hover:bg-white dark:hover:bg-slate-900/60 hover:text-indigo-600 dark:hover:text-indigo-400 transition-all"
              >
                <Plus className="h-4 w-4" />
                <span>{t("kanban.addColumn")}</span>
              </button>
            )}
          </div>
        )}

        {viewMode === "list" && (
          <ListView
            project={project}
            onCardClick={(card) => handleOpenCard(card.id)}
            onRefresh={() => router.refresh()}
            searchQuery={deferredSearchQuery}
            priorityFilter={priorityFilter}
            typeFilter={typeFilter}
          />
        )}

        {viewMode === "analytics" && <AnalyticsView project={project} />}

        {viewMode === "calendar" && (
          <CalendarView
            project={project}
            onCardClick={(card) => handleOpenCard(card.id)}
            searchQuery={deferredSearchQuery}
            priorityFilter={priorityFilter}
            typeFilter={typeFilter}
          />
        )}
      </div>

      {/* Save View Modal */}
      {isSavingView && (
        <Modal labelledBy="save-view-title">
            <ModalHeader>
              <div className="flex items-center gap-2">
                <Bookmark className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <h3 id="save-view-title" className="font-bold text-sm text-slate-900 dark:text-white">
                  {t("savedViews.saveViewTitle")}
                </h3>
              </div>
              <ModalCloseButton onClick={() => setIsSavingView(false)} label={t("cardModal.close")} />
            </ModalHeader>

            <ModalBody>
            <form id="save-view-form" onSubmit={handleSaveView} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t("savedViews.saveViewTitle")}
                </label>
                <input
                  type="text"
                  required
                  placeholder={t("savedViews.viewNamePlaceholder")}
                  value={newViewName}
                  onChange={(e) => setNewViewName(e.target.value)}
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  autoFocus
                />
              </div>

              {/* Filter summary preview */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 border border-slate-200 dark:border-slate-800 text-xs space-y-1 text-slate-600 dark:text-slate-400">
                <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1">{t("savedViews.filterCriteria")}</p>
                <p>• {t("savedViews.filterSearch")} <span className="font-medium text-slate-900 dark:text-slate-200">{searchQuery || t("savedViews.filterNone")}</span></p>
                <p>• {t("savedViews.filterPriority")} <span className="font-medium text-slate-900 dark:text-slate-200">{priorityFilter === "ALL" ? t("kanban.allPriorities") : priorityLabel(t, priorityFilter)}</span></p>
                <p>• {t("savedViews.filterCardType")} <span className="font-medium text-slate-900 dark:text-slate-200">
                  {typeFilter === "ALL" ? t("savedViews.filterAll") : typeFilter === "NONE" ? t("savedViews.filterNoType") : project.cardTypes?.find((ct: any) => ct.id === typeFilter)?.name || typeFilter}
                </span></p>
                <p>• {t("savedViews.filterLayout")} <span className="font-medium text-slate-900 dark:text-slate-200">{t(`views.${viewMode}`)}</span></p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="setDefaultView"
                  checked={newViewIsDefault}
                  onChange={(e) => setNewViewIsDefault(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer"
                />
                <label htmlFor="setDefaultView" className="text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  {t("savedViews.setDefault")}
                </label>
              </div>

            </form>
            </ModalBody>

            <ModalFooter>
              <ModalDismissButton onClick={() => setIsSavingView(false)}>{t("kanban.cancel")}</ModalDismissButton>
              <button
                type="submit"
                form="save-view-form"
                disabled={savingViewLoading || !newViewName.trim()}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors shadow-md shadow-indigo-600/20"
              >
                {savingViewLoading ? t("savedViews.saving") : t("savedViews.save")}
              </button>
            </ModalFooter>
        </Modal>
      )}

      {/* Card Detail Modal */}
      {activeCard && (
        <CardDetailModal
          key={activeCard.id}
          card={{
            ...activeCard,
            project: activeCard.project || { key: project.key, id: project.id },
          }}
          columns={project.columns}
          projectKey={project.key}
          cardTypes={project.cardTypes}
          members={project.members}
          onClose={handleCloseCard}
          onRefresh={() => router.refresh()}
          onOpenCard={handleOpenCard}
        />
      )}

      {/* Edit Project Modal */}
      {isEditProjectOpen && (
        <EditProjectModal
          project={project}
          onClose={() => setIsEditProjectOpen(false)}
          onUpdateSuccess={() => {
            router.refresh();
          }}
        />
      )}

      {/* Project Members & Access Modal */}
      {isMembersModalOpen && (
        <ProjectMembersModal
          project={project}
          onClose={() => setIsMembersModalOpen(false)}
          onMembersChange={() => {
            router.refresh();
          }}
        />
      )}

      {/* Project Outbound Webhooks Modal */}
      {isWebhooksModalOpen && (
        <WebhookManagerModal
          project={project}
          onClose={() => setIsWebhooksModalOpen(false)}
        />
      )}
    </main>
  );
}

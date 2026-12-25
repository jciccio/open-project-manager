import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ReadResourceRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
  ErrorCode,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { isPublicError, publicErrorMessage } from "@/mcp/errors";
import { MCP_RESOURCES, MCP_RESOURCE_TEMPLATES } from "@/mcp/resourceCatalog";
import { assertHexColor } from "@/lib/colors";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { deleteRowsAndAttachmentFiles } from "@/lib/attachmentCleanup";
import { lastColumnError } from "@/lib/columnGuards";
import { DEFAULT_CARD_TYPES } from "@/lib/cardTypeDefaults";
import { cardPage, cardPageQuery, decodeCardCursor, fetchCardsByPriority } from "@/lib/cardPagination";
import { generateProjectKey } from "@/lib/projectKey";
import { createScopedLabel } from "@/lib/scopedLabels";
import { accessDenial, verifyProjectAccess, type ProjectRole } from "@/lib/permissions";
import type { ServiceErrorKind } from "@/lib/services/result";
import { DEFAULT_PROJECT_COLUMNS, parseColumnGroupFilter } from "@/lib/columnGroups";
import { parseColumnCreate, parseColumnUpdate } from "@/lib/validation/columns";
import { CardCreateSchema, CardReorderSchema, CardUpdateSchema } from "@/lib/validation/cards";
import { CardTypeCreateSchema, CardTypeUpdateSchema } from "@/lib/validation/cardTypes";
import { parseInput } from "@/lib/validation/errors";
import {
  PROJECT_SORTS_API,
  PROJECT_STATUSES,
  PROJECT_STATUS_FILTERS_API,
  ProjectNameSchema,
  ProjectRankSchema,
  ProjectReorderSchema,
  ProjectSortApiSchema,
  ProjectStatusFilterApiSchema,
  ProjectStatusNoteSchema,
  ProjectStatusSchema,
  resolveProjectStatusUpdate,
} from "@/lib/validation/projects";
import { INVALID_LINK_URL_ERROR, SafeUrlSchema } from "@/lib/validation/safeUrl";
import { SavedViewCreateSchema, SavedViewUpdateSchema } from "@/lib/validation/views";
import * as cardsService from "@/lib/services/cards";
import * as cardTransferService from "@/lib/services/cardTransfer";
import * as commentsService from "@/lib/services/comments";
import * as projectsService from "@/lib/services/projects";
import * as relationsService from "@/lib/services/relations";
import type { z } from "zod";
import {
  McpCountCardsArgsSchema,
  McpListCardsArgsSchema,
  buildCardWhere,
  countCards,
  parseCardOrderBy,
  validateCardGroupBy,
} from "@/lib/cardFilters";
import {
  DETAIL_CARD_FIELDS,
  LIST_CARD_FIELDS,
  buildDetailCardInclude,
  buildListCardInclude,
  parseCardFields,
  parseOptionalBoolean,
  shapeDetailCard,
  shapeListCard,
  toCompactComment,
  toCompactWriteCard,
} from "@/mcp/responseShaping";

const DEFAULT_LIST_CARDS_LIMIT = 100;

function requireUserId(providedUserId?: string): string {
  if (providedUserId) return providedUserId;
  throw new Error(
    "userId is required — MCP tool calls must include an authenticated userId."
  );
}

// `id` addresses the record and `userId` is the identity an unpinned stdio client
// sends; neither belongs in the strict input schemas.
function parseToolInput<T>(schema: z.ZodType<T>, args: Record<string, any>, envelopeKeys: string[] = []): T {
  const input = Object.fromEntries(
    Object.entries(args).filter(([key]) => !["id", "userId", ...envelopeKeys].includes(key))
  );
  const parsed = parseInput(schema, input);
  if (!parsed.success) throw new Error(parsed.error);
  return parsed.data;
}

function parseProjectName(value: unknown): string {
  const parsed = parseInput(ProjectNameSchema, value);
  if (!parsed.success) throw new Error(parsed.error);
  return parsed.data;
}

const SERVICE_NO_ACCESS_ERRORS = new Set([
  "Unauthorized",
  "Unauthorized or card not found",
  "Unauthorized or relation not found",
  "Card not found or access denied",
  "Attachment not found or access denied",
  "Project not found or access denied",
  "Target project not found",
  "Card not found",
  "Access denied",
]);

async function requireProjectRole(
  projectId: string,
  userId: string,
  requiredRole: ProjectRole,
  action: string,
  notFoundMessage: string
): Promise<void> {
  const denied = await accessDenial(projectId, userId, requiredRole);
  if (denied === "not_found") throw new Error(notFoundMessage);
  if (denied === "forbidden") {
    throw new Error(`Insufficient permission: ${action} requires ${requiredRole} on this project.`);
  }
}

// A tool reports "no access" and "does not exist" the same way so a caller can't
// learn that a record exists, while a caller who already has read access gets
// an explicit permission error when their role is below the required level.
function unwrapService<T>(
  res: { success: boolean; data?: T; error?: string; kind?: ServiceErrorKind },
  notFoundMessage: string,
  forbiddenMessage?: string
): T {
  if (res.success) return res.data as T;
  if (res.kind === "forbidden") {
    throw new Error(
      res.error && !SERVICE_NO_ACCESS_ERRORS.has(res.error)
        ? res.error
        : (forbiddenMessage ?? "Insufficient permission for this action on this project.")
    );
  }
  throw new Error(!res.error || SERVICE_NO_ACCESS_ERRORS.has(res.error) ? notFoundMessage : res.error);
}

function narrowMcpCard<T extends Record<string, any>>(card: T): Omit<T, "comments" | "activities" | "links"> {
  if (!card || typeof card !== "object") return card;
  const { comments, activities, links, ...cleanCard } = card;
  return cleanCard as Omit<T, "comments" | "activities" | "links">;
}

async function formatWriteCard(card: Record<string, any>, compact: boolean | undefined, narrow = false) {
  if (compact) {
    let projectKey: string | null = card.project?.key ?? null;
    if (!projectKey && typeof card.identifier !== "string" && card.projectId) {
      const project = await db.project.findUnique({
        where: { id: card.projectId },
        select: { key: true },
      });
      projectKey = project?.key ?? null;
    }
    return toCompactWriteCard(card, projectKey);
  }
  return narrow ? narrowMcpCard(card) : card;
}

function filterJsonArg(value: unknown) {
  return value !== null && typeof value === "object" ? JSON.stringify(value) : value;
}

function emptyToNull(value: unknown) {
  return value === "" ? null : value;
}

export const MCP_TOOLS = [
  {
    name: "list_projects",
    description: "List all projects in the workspace, optionally filtering by status, archived state, or key, sorting by created date, manual rank, or name, and omitting descriptions or returning compact summaries.",
    inputSchema: {
      type: "object",
      properties: {
        isArchived: {
          type: "boolean",
          description: "Whether to list archived projects (default: false; ignored when status is provided)",
        },
        status: {
          type: "string",
          enum: [...PROJECT_STATUS_FILTERS_API],
          description: "Filter by project status: ACTIVE, MAINTENANCE, ARCHIVED, or ALL",
        },
        sort: {
          type: "string",
          enum: [...PROJECT_SORTS_API],
          description: "Sort order: created (default, newest first), rank/manual (ranked projects ascending, then unranked newest first), or name",
        },
        key: {
          type: "string",
          description: "Optional project key to look up (case-insensitive, e.g. OPM)",
        },
        includeDescription: {
          type: "boolean",
          description: "Include project descriptions in results (default: true; set false to reduce payload size)",
        },
        compact: {
          type: "boolean",
          description: "If true, return minimal project summaries ({id, key, name, status, rank, isArchived, _count}) without descriptions or timestamps",
        },
        userId: {
          type: "string",
          description: "Optional User ID to scope projects",
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "get_project",
    description: "Retrieve a project's overview: its fields, columns with per-column counts of non-archived cards, labels, card types, and total and archived card counts. Cards are not embedded; page through them with list_cards (limit and cursor).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "The ID of the project" },
      },
      required: ["id"],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "create_project",
    description: "Create a new project with default Kanban columns (Backlog, To Do, In Progress, Done).",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Name of the project" },
        description: { type: "string", description: "Optional project description" },
        color: { type: "string", description: "Hex color code (e.g. #6366f1)" },
        key: { type: "string", description: "Requested project key (auto-generated from name if omitted; de-duplicated per user if already taken)" },
        userId: { type: "string", description: "Owner user ID (defaults to active session/admin)" },
      },
      required: ["name"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "update_project",
    description: "Update project metadata, status (ACTIVE, MAINTENANCE, ARCHIVED), status note, manual rank, or archive/unarchive state.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Project ID to update" },
        name: { type: "string", description: "New project name" },
        description: { type: "string", description: "New project description" },
        color: { type: "string", description: "New color hex code" },
        status: {
          type: "string",
          enum: [...PROJECT_STATUSES],
          description: "Project status: ACTIVE, MAINTENANCE, or ARCHIVED",
        },
        statusNote: {
          type: "string",
          description: "Optional short status note (max 200 characters; empty string clears it)",
        },
        rank: {
          type: ["number", "null"],
          description: "Manual priority rank (non-negative integer, lower ranks appear first; null clears rank)",
        },
        isArchived: { type: "boolean", description: "Archive or unarchive state (synced with status)" },
      },
      required: ["id"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "reorder_projects",
    description: "Set manual priority ranks for multiple projects atomically. Requires ADMIN on each project.",
    inputSchema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          description: "List of project rank updates ({id, rank}, where rank is a non-negative integer or null to unrank)",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "Project ID" },
              rank: {
                type: ["number", "null"],
                description: "Manual rank (non-negative integer, lower appears first; null to unrank)",
              },
            },
            required: ["id", "rank"],
          },
        },
      },
      required: ["items"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "delete_project",
    description: "Permanently delete a project and all associated columns, cards, and comments.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Project ID to delete" },
      },
      required: ["id"],
    },
    annotations: {
      destructiveHint: true,
    },
  },
  {
    name: "list_columns",
    description: "List columns for a given project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID" },
      },
      required: ["projectId"],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "create_column",
    description: "Add a new column to a project board.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Target project ID" },
        name: { type: "string", description: "Column name" },
        order: { type: "number", description: "Optional column order position index" },
        isDone: {
          type: "boolean",
          description: "Shorthand for group COMPLETED (true). Must agree with group when both are given.",
        },
        group: {
          type: "string",
          enum: ["BACKLOG", "UNSTARTED", "STARTED", "COMPLETED", "CANCELLED"],
          description:
            "State group. COMPLETED columns are done (cards get completedAt); CANCELLED columns are closed without completing.",
        },
        color: { type: "string", description: "Hex color like #6366f1, or empty string to clear" },
        description: { type: "string", description: "Column description, or empty string to clear" },
      },
      required: ["projectId", "name"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "update_column",
    description:
      "Update a column's name, position, state group, color or description. Moving into or out of the COMPLETED group bulk-updates completedAt on the column's cards.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Column ID" },
        name: { type: "string", description: "New column name" },
        order: { type: "number", description: "New order position index" },
        isDone: {
          type: "boolean",
          description: "Shorthand for group COMPLETED (true). Must agree with group when both are given.",
        },
        group: {
          type: "string",
          enum: ["BACKLOG", "UNSTARTED", "STARTED", "COMPLETED", "CANCELLED"],
          description:
            "State group. COMPLETED columns are done (cards get completedAt); CANCELLED columns are closed without completing.",
        },
        color: { type: "string", description: "Hex color like #6366f1, or empty string to clear" },
        description: { type: "string", description: "Column description, or empty string to clear" },
      },
      required: ["id"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "delete_column",
    description: "Delete a column from a project.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Column ID to delete" },
      },
      required: ["id"],
    },
    annotations: {
      destructiveHint: true,
    },
  },
  {
    name: "list_cards",
    description: "Query and filter task cards by project, column, priority, assignee owner, labels, due dates, parent/subtask, or a free-text search across title/description.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Filter by project ID" },
        columnId: { type: "string", description: "Filter by column ID" },
        priority: { type: "string", description: "Filter by priority (NONE, LOW, MEDIUM, HIGH, URGENT)" },
        owner: { type: "string", description: "Filter by assignee owner name" },
        assignedTo: { type: "string", description: "Filter by assigned user ID" },
        query: { type: "string", description: "Free-text search across card title and description (case-insensitive substring match)" },
        parentId: { type: "string", description: "Filter by parent card ID" },
        hasParent: { type: "boolean", description: "Filter cards that have a parent (true) or are root cards (false)" },
        typeId: { type: "string", description: "Filter by card type ID" },
        columnGroup: {
          type: "array",
          items: { type: "string", enum: ["BACKLOG", "UNSTARTED", "STARTED", "COMPLETED", "CANCELLED"] },
          description: "Only cards whose column is in one of these state groups",
        },
        stateGroup: {
          type: "array",
          items: { type: "string", enum: ["BACKLOG", "UNSTARTED", "STARTED", "COMPLETED", "CANCELLED"] },
          description: "Alias for columnGroup",
        },
        labelIds: {
          type: "array",
          items: { type: "string" },
          description: "Filter cards that have at least one of these label IDs",
        },
        dueBefore: { type: "string", description: "Filter cards due on or before this ISO date" },
        dueAfter: { type: "string", description: "Filter cards due on or after this ISO date" },
        isOverdue: { type: "boolean", description: "Filter cards that are overdue (due before the start of today UTC, in open non-cancelled columns)" },
        orderBy: {
          type: "string",
          enum: ["created", "createdAt", "updated", "updatedAt", "due", "dueDate", "priority", "order"],
          description: "Field to order cards by",
        },
        orderDirection: {
          type: "string",
          enum: ["asc", "desc"],
          description: "Order direction (asc or desc)",
        },
        count: {
          type: "boolean",
          description: "If true, return card count rather than card objects",
        },
        groupBy: {
          type: "string",
          enum: ["column", "priority", "label"],
          description: "Group counts by column, priority, or label when count is true",
        },
        isArchived: { type: "boolean", description: "Filter by archived status (default: false)" },
        limit: { type: "number", description: "Maximum number of cards to return (1-100, default 100)" },
        cursor: {
          type: "string",
          description: "The nextCursor value from the previous page (returns the cards after it). Cursor pagination is only supported with orderBy='order'; other sort orders return nextCursor: null.",
        },
        compact: {
          type: "boolean",
          description: "If true, omit descriptions and nested relations (labels, assignees, type, parent, children) and return compact card summaries including identifier",
        },
        includeDescription: {
          type: "boolean",
          description: "Include card descriptions (default: true, or false when compact is true)",
        },
        fields: {
          type: "array",
          items: { type: "string", enum: [...LIST_CARD_FIELDS] },
          description: "Explicit list of card fields to return (e.g. ['identifier', 'title', 'columnId', 'priority'])",
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "count_cards",
    description: "Get a fast count of cards matching filters, optionally grouped by column, priority, or label.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Filter by project ID" },
        columnId: { type: "string", description: "Filter by column ID" },
        priority: { type: "string", description: "Filter by priority (NONE, LOW, MEDIUM, HIGH, URGENT)" },
        owner: { type: "string", description: "Filter by assignee owner name" },
        assignedTo: { type: "string", description: "Filter by assigned user ID" },
        query: { type: "string", description: "Free-text search across card title and description" },
        parentId: { type: "string", description: "Filter by parent card ID" },
        hasParent: { type: "boolean", description: "Filter cards that have a parent (true) or are root cards (false)" },
        typeId: { type: "string", description: "Filter by card type ID" },
        columnGroup: {
          type: "array",
          items: { type: "string", enum: ["BACKLOG", "UNSTARTED", "STARTED", "COMPLETED", "CANCELLED"] },
          description: "Only cards whose column is in one of these state groups",
        },
        stateGroup: {
          type: "array",
          items: { type: "string", enum: ["BACKLOG", "UNSTARTED", "STARTED", "COMPLETED", "CANCELLED"] },
          description: "Alias for columnGroup",
        },
        labelIds: {
          type: "array",
          items: { type: "string" },
          description: "Filter cards that have at least one of these label IDs",
        },
        dueBefore: { type: "string", description: "Filter cards due on or before this ISO date" },
        dueAfter: { type: "string", description: "Filter cards due on or after this ISO date" },
        isOverdue: { type: "boolean", description: "Filter cards that are overdue (due before the start of today UTC, in open non-cancelled columns)" },
        isArchived: { type: "boolean", description: "Filter by archived status (default: false)" },
        groupBy: {
          type: "string",
          enum: ["column", "priority", "label"],
          description: "Group counts by column, priority, or label",
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "get_card",
    description: "Retrieve details for a specific task card, with optional compact mode, comment/description toggles, or explicit field projection.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Task card ID" },
        compact: {
          type: "boolean",
          description: "If true, omit description, comments, links, project, labels, assignees, parent, and children",
        },
        includeComments: {
          type: "boolean",
          description: "Include card comments (default: true, or false when compact is true)",
        },
        includeDescription: {
          type: "boolean",
          description: "Include card description (default: true, or false when compact is true)",
        },
        fields: {
          type: "array",
          items: { type: "string", enum: [...DETAIL_CARD_FIELDS] },
          description: "Explicit list of card fields to return (e.g. ['identifier', 'title', 'columnId', 'priority'])",
        },
      },
      required: ["id"],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "get_card_by_identifier",
    description: "Retrieve task card details using human-readable identifier (e.g. OPM-42 or PROJ-1), with optional compact mode, comment/description toggles, or explicit field projection.",
    inputSchema: {
      type: "object",
      properties: {
        identifier: { type: "string", description: "Human-readable identifier like OPM-42" },
        compact: {
          type: "boolean",
          description: "If true, omit description, comments, links, project, labels, assignees, parent, and children",
        },
        includeComments: {
          type: "boolean",
          description: "Include card comments (default: true, or false when compact is true)",
        },
        includeDescription: {
          type: "boolean",
          description: "Include card description (default: true, or false when compact is true)",
        },
        fields: {
          type: "array",
          items: { type: "string", enum: [...DETAIL_CARD_FIELDS] },
          description: "Explicit list of card fields to return (e.g. ['identifier', 'title', 'columnId', 'priority'])",
        },
        userId: { type: "string", description: "Owner user ID (defaults to active session/admin)" },
      },
      required: ["identifier"],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "create_card",
    description: "Create a new task card in a project column.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID" },
        columnId: { type: "string", description: "Target column ID" },
        title: { type: "string", description: "Card title" },
        description: { type: "string", description: "Detailed description of the task" },
        priority: { type: "string", description: "Priority level: LOW, MEDIUM, HIGH, URGENT (default: MEDIUM)" },
        points: { type: "number", description: "Story points estimation" },
        owner: { type: "string", description: "Assignee or owner name" },
        dueDate: { type: "string", description: "ISO date string for deadline (e.g. 2026-09-01)" },
        parentId: { type: "string", description: "Optional parent card ID" },
        labelIds: { type: "array", items: { type: "string" }, description: "Optional list of label IDs to attach to the card" },
        assigneeIds: { type: "array", items: { type: "string" }, description: "Optional list of assigned user IDs" },
        typeId: { type: "string", description: "Optional card type ID" },
        compact: { type: "boolean", description: "If true, return only {id, identifier, projectId, columnId, number, title, updatedAt}" },
      },
      required: ["projectId", "columnId", "title"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "update_card",
    description: "Update task card fields (title, description, priority, story points, owner, due date, columnId, parentId, labelIds, assigneeIds, typeId).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Card ID to update" },
        title: { type: "string", description: "Updated card title" },
        description: { type: "string", description: "Updated card description" },
        priority: { type: "string", description: "Updated priority (LOW, MEDIUM, HIGH, URGENT)" },
        points: { type: "number", description: "Updated story points" },
        owner: { type: "string", description: "Updated assignee owner name" },
        dueDate: { type: "string", description: "Updated ISO due date string or empty string to clear" },
        columnId: { type: "string", description: "Move to a different column ID" },
        parentId: { type: "string", description: "Updated parent card ID or empty string to detach" },
        labelIds: { type: "array", items: { type: "string" }, description: "Updated list of label IDs (pass [] to clear)" },
        assigneeIds: { type: "array", items: { type: "string" }, description: "Optional list of assigned user IDs" },
        typeId: { type: "string", description: "Updated card type ID or empty string to clear" },
        compact: { type: "boolean", description: "If true, return only {id, identifier, projectId, columnId, number, title, updatedAt}" },
      },
      required: ["id"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "move_card",
    description: "Move a task card to another column or update its order position index.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Card ID to move" },
        targetColumnId: { type: "string", description: "Target column ID" },
        newOrder: { type: "number", description: "New order position index (default: 0)" },
        compact: { type: "boolean", description: "If true, return only {id, identifier, projectId, columnId, number, title, updatedAt}" },
      },
      required: ["id", "targetColumnId"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "move_card_to_project",
    description:
      "Move a task card, with its subtasks, to another project. Each moved card gets the next free number there; its old identifier keeps resolving through get_card_by_identifier. Labels and the card type are matched by name in the target project and created if missing. Assignees without access to the target project are removed. A subtask can't be moved on its own: move its parent.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Card ID to move" },
        targetProjectId: { type: "string", description: "Project ID to move the card into" },
        targetColumnId: {
          type: "string",
          description:
            "Optional column in the target project. Default: the column with the same name, else the first column in the same state group, else the first column",
        },
        compact: { type: "boolean", description: "If true, return compact card summary alongside moved identifiers" },
      },
      required: ["id", "targetProjectId"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "reorder_cards",
    description: "Reorder multiple task cards in bulk atomically.",
    inputSchema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          description: "List of items containing card ID, order, and optional columnId",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "Card ID" },
              order: { type: "number", description: "New order position value" },
              columnId: { type: "string", description: "Optional target column ID" },
            },
            required: ["id", "order"],
          },
        },
      },
      required: ["items"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "delete_card",
    description: "Delete a task card permanently.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Card ID to delete" },
      },
      required: ["id"],
    },
    annotations: {
      destructiveHint: true,
    },
  },
  {
    name: "archive_card",
    description: "Archive a task card so it is hidden from active project board views.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Card ID to archive" },
        compact: { type: "boolean", description: "If true, return only {id, identifier, projectId, columnId, number, title, updatedAt}" },
      },
      required: ["id"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "unarchive_card",
    description: "Unarchive a task card so it is restored to active project board views.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Card ID to unarchive" },
        compact: { type: "boolean", description: "If true, return only {id, identifier, projectId, columnId, number, title, updatedAt}" },
      },
      required: ["id"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "add_comment",
    description: "Add a comment feed entry to a task card.",
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Target card ID" },
        content: { type: "string", description: "Comment body text" },
        compact: { type: "boolean", description: "If true, return only {id, cardId, createdAt}" },
      },
      required: ["cardId", "content"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "add_card_relation",
    description: "Add a dependency or relationship between two cards (BLOCKS, BLOCKED_BY, RELATES_TO).",
    inputSchema: {
      type: "object",
      properties: {
        sourceCardId: { type: "string", description: "Source card ID" },
        targetCardId: { type: "string", description: "Target card ID" },
        type: {
          type: "string",
          enum: ["BLOCKS", "BLOCKED_BY", "RELATES_TO"],
          description: "Relation type (default BLOCKS). BLOCKED_BY is stored as the reverse BLOCKS.",
        },
      },
      required: ["sourceCardId", "targetCardId"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "remove_card_relation",
    description: "Delete an existing card relation by ID.",
    inputSchema: {
      type: "object",
      properties: {
        relationId: { type: "string", description: "CardRelation ID to remove" },
      },
      required: ["relationId"],
    },
    annotations: {
      destructiveHint: true,
    },
  },
  {
    name: "get_card_relations",
    description: "List all relations (blocking, blocked by, relates to) for a specific card.",
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Card ID to query relations for" },
      },
      required: ["cardId"],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "list_comments",
    description: "List all comments for a specific task card.",
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Target card ID" },
      },
      required: ["cardId"],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "list_card_activity",
    description: "List the audit trail / activity log of events for a specific task card.",
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Target card ID" },
      },
      required: ["cardId"],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "update_comment",
    description: "Update the text content of an existing comment.",
    inputSchema: {
      type: "object",
      properties: {
        commentId: { type: "string", description: "Target comment ID" },
        content: { type: "string", description: "New comment body text" },
        compact: { type: "boolean", description: "If true, return only {id, cardId, createdAt}" },
      },
      required: ["commentId", "content"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "list_labels",
    description: "List custom labels available in the workspace or specific project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Optional project ID scope" },
        userId: { type: "string", description: "Optional user ID scope" },
      },
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "create_label",
    description: "Create a new custom color-coded label.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Label name" },
        color: { type: "string", description: "Color hex code (default: #3b82f6)" },
        description: { type: "string", description: "Optional description of what the label means or how to use it" },
        projectId: { type: "string", description: "Optional project ID scope" },
        userId: { type: "string", description: "Optional user ID scope" },
      },
      required: ["name"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "update_label",
    description: "Update a label's color or description.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Label ID" },
        color: { type: "string", description: "New color hex code" },
        description: { type: "string", description: "New description, or empty string to clear" },
      },
      required: ["id"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "list_card_types",
    description: "List the custom card/work-item types configured for a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID" },
      },
      required: ["projectId"],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "create_card_type",
    description: "Create a new custom card/work-item type for a project (e.g. Bug, Feature, Chore).",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID" },
        name: { type: "string", description: "Type name" },
        icon: { type: "string", description: "Icon identifier (default: Tag)" },
        color: { type: "string", description: "Color hex code (default: #6366f1)" },
      },
      required: ["projectId", "name"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "update_card_type",
    description: "Update a card type's name, icon, or color.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Card type ID" },
        name: { type: "string", description: "Updated type name" },
        icon: { type: "string", description: "Updated icon identifier" },
        color: { type: "string", description: "Updated color hex code" },
      },
      required: ["id"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "delete_card_type",
    description: "Delete a card type. Cards using it keep their other fields but revert to no type.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Card type ID to delete" },
      },
      required: ["id"],
    },
    annotations: {
      destructiveHint: true,
    },
  },
  {
    name: "add_attachment",
    description: "Upload a file attachment to a task card using a base64-encoded string.",
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Target task card ID" },
        filename: { type: "string", description: "Original filename" },
        contentBase64: { type: "string", description: "Base64-encoded file contents" },
        mimeType: { type: "string", description: "Optional MIME type (e.g. image/png, text/plain)" },
        userId: { type: "string", description: "Optional user ID scope" },
      },
      required: ["cardId", "filename", "contentBase64"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "list_attachments",
    description: "List all file attachments associated with a specific task card.",
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Target task card ID" },
      },
      required: ["cardId"],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "delete_attachment",
    description: "Delete a task card attachment permanently by ID.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Attachment ID to delete" },
        userId: { type: "string", description: "Optional user ID scope" },
      },
      required: ["id"],
    },
    annotations: {
      destructiveHint: true,
    },
  },
  {
    name: "add_card_link",
    description: "Add an external link (URL) to a task card.",
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string", description: "Target task card ID" },
        url: { type: "string", description: "URL to attach" },
        title: { type: "string", description: "Optional title for the link" },
      },
      required: ["cardId", "url"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "remove_card_link",
    description: "Delete an external link from a task card by its link ID.",
    inputSchema: {
      type: "object",
      properties: {
        linkId: { type: "string", description: "Link ID to remove" },
      },
      required: ["linkId"],
    },
    annotations: {
      destructiveHint: true,
    },
  },
  {
    name: "list_saved_views",
    description: "List all saved filter views configured for a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Target project ID" },
      },
      required: ["projectId"],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
    },
  },
  {
    name: "create_saved_view",
    description: "Create a named saved view with a JSON filter configuration for a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID to attach the view to" },
        name: { type: "string", description: "Display name of the saved view" },
        filterJson: { type: "string", description: "JSON string or object of filter parameters" },
        isDefault: { type: "boolean", description: "Whether this view should be the default" },
      },
      required: ["projectId", "name"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "update_saved_view",
    description: "Update an existing saved view's name, filter configuration, or default status.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Saved view ID to update" },
        name: { type: "string", description: "New display name" },
        filterJson: { type: "string", description: "New JSON filter configuration" },
        isDefault: { type: "boolean", description: "Set as default view" },
      },
      required: ["id"],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
    },
  },
  {
    name: "delete_saved_view",
    description: "Delete a saved view permanently by ID.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Saved view ID to delete" },
      },
      required: ["id"],
    },
    annotations: {
      destructiveHint: true,
    },
  },
];

function accessibleProjectsFilter(userId: string) {
  return [{ userId }, { members: { some: { userId } } }];
}

async function loadProjectOverview(projectId: string, userId: string) {
  if (!(await verifyProjectAccess(projectId, userId, "VIEWER"))) return null;
  const project = await db.project.findUnique({
    where: { id: projectId },
    include: {
      columns: {
        orderBy: { order: "asc" },
        include: { _count: { select: { cards: { where: { isArchived: false } } } } },
      },
      labels: { orderBy: { name: "asc" } },
      cardTypes: { orderBy: { name: "asc" } },
    },
  });
  if (!project) return null;

  const archivedCardCount = await db.card.count({ where: { projectId: project.id, isArchived: true } });
  const columns = project.columns.map(({ _count, ...column }) => ({ ...column, cardCount: _count.cards }));
  return {
    ...project,
    columns,
    cardCount: columns.reduce((total, column) => total + column.cardCount, 0),
    archivedCardCount,
  };
}

async function projectStatusSummary(projectId: string, userId: string) {
  const overview = await loadProjectOverview(projectId, userId);
  if (!overview) return null;

  const where = { projectId: overview.id, isArchived: false };
  const [byColumn, byPriority] = await Promise.all([
    db.card.groupBy({ by: ["columnId"], where, _sum: { points: true } }),
    db.card.groupBy({ by: ["priority"], where, _count: { _all: true } }),
  ]);
  const pointsByColumn = new Map(byColumn.map((row) => [row.columnId, row._sum.points ?? 0]));
  const columns = overview.columns.map((column) => ({
    name: column.name,
    group: column.group,
    isDone: column.isDone,
    cardCount: column.cardCount,
    points: pointsByColumn.get(column.id) ?? 0,
  }));

  return {
    project: { id: overview.id, key: overview.key, name: overview.name, description: overview.description },
    cardCount: overview.cardCount,
    archivedCardCount: overview.archivedCardCount,
    totalPoints: columns.reduce((total, column) => total + column.points, 0),
    columns,
    cardsByPriority: Object.fromEntries(byPriority.map((row) => [row.priority, row._count._all])),
  };
}

export function isKnownMcpTool(name: unknown): name is string {
  return typeof name === "string" && MCP_TOOLS.some((tool) => tool.name === name);
}

export async function executeMcpTool(
  name: string,
  args: Record<string, any> = {},
  ctx: { userId: string }
): Promise<any> {
  const userId = ctx.userId;
  switch (name) {
    case "list_projects": {
      const compact = parseOptionalBoolean(args.compact, "compact") ?? false;
      const includeDescription = parseOptionalBoolean(args.includeDescription, "includeDescription");
      const keyFilter =
        typeof args.key === "string" && args.key.trim() ? args.key.trim().toUpperCase() : undefined;

      let statusWhere: Prisma.ProjectWhereInput;
      if (args.status !== undefined && args.status !== null) {
        const parsedStatus = parseInput(ProjectStatusFilterApiSchema, args.status);
        if (!parsedStatus.success) throw new Error(parsedStatus.error);
        if (parsedStatus.data === "ALL") {
          statusWhere = {};
        } else if (parsedStatus.data === "ARCHIVED") {
          statusWhere = { isArchived: true };
        } else {
          statusWhere = { status: parsedStatus.data, isArchived: false };
        }
      } else {
        const isArchived = args.isArchived ?? false;
        statusWhere = { isArchived };
      }

      const where: Prisma.ProjectWhereInput = {
        OR: accessibleProjectsFilter(userId),
        ...statusWhere,
        ...(keyFilter ? { key: keyFilter } : {}),
      };

      let orderBy: Prisma.ProjectOrderByWithRelationInput[] = [{ createdAt: "desc" }];
      if (args.sort !== undefined && args.sort !== null) {
        const parsedSort = parseInput(ProjectSortApiSchema, args.sort);
        if (!parsedSort.success) throw new Error(parsedSort.error);
        orderBy = projectsService.buildProjectOrderBy(parsedSort.data);
      }

      if (compact) {
        const projects = await db.project.findMany({
          where,
          orderBy,
          select: {
            id: true,
            key: true,
            name: true,
            status: true,
            rank: true,
            isArchived: true,
            ...(includeDescription === true ? { description: true } : {}),
            _count: { select: { cards: true, columns: true } },
          },
        });
        return { success: true, projects };
      }

      if (includeDescription === false) {
        const projects = await db.project.findMany({
          where,
          orderBy,
          select: {
            id: true,
            userId: true,
            name: true,
            key: true,
            color: true,
            visibility: true,
            isArchived: true,
            status: true,
            statusNote: true,
            rank: true,
            createdAt: true,
            updatedAt: true,
            _count: { select: { cards: true, columns: true } },
          },
        });
        return { success: true, projects };
      }

      const projects = await db.project.findMany({
        where,
        orderBy,
        include: {
          _count: { select: { cards: true, columns: true } },
        },
      });
      return { success: true, projects };
    }

    case "get_project": {
      const project = await loadProjectOverview(args.id, userId);
      if (!project) throw new Error(`Project with ID ${args.id} not found.`);
      return { success: true, project };
    }

    case "create_project": {
      const { id: projectId } = unwrapService(
        await projectsService.createProject(
          {
            name: args.name,
            key: args.key,
            description: args.description || undefined,
            color: args.color || undefined,
            visibility: args.visibility,
          },
          userId
        ),
        "Project could not be created."
      );
      const project = await db.project.findUnique({
        where: { id: projectId },
        include: { columns: true, cardTypes: true, members: true },
      });
      return { success: true, project };
    }

    case "update_project": {
      const existingProject = await db.project.findUnique({ where: { id: args.id } });
      if (!existingProject) throw new Error(`Project with ID ${args.id} not found.`);
      await requireProjectRole(existingProject.id, userId, "ADMIN", "updating a project", `Project with ID ${args.id} not found.`);

      const data: any = {};
      if (args.name !== undefined) data.name = parseProjectName(args.name);
      if (args.description !== undefined) data.description = args.description;
      if (args.color !== undefined) data.color = assertHexColor(args.color);

      let parsedStatusValue;
      if (args.status !== undefined) {
        const parsedStatus = parseInput(ProjectStatusSchema, args.status);
        if (!parsedStatus.success) throw new Error(parsedStatus.error);
        parsedStatusValue = parsedStatus.data;
      }

      if (args.status !== undefined || args.isArchived !== undefined) {
        const resolved = resolveProjectStatusUpdate({
          status: parsedStatusValue,
          isArchived: args.isArchived,
          currentStatus: existingProject.status,
        });
        if (!resolved.ok) throw new Error(resolved.error);
        if (resolved.status !== undefined) data.status = resolved.status;
        if (resolved.isArchived !== undefined) data.isArchived = resolved.isArchived;
      }

      if (args.statusNote !== undefined) {
        const parsedNote = parseInput(ProjectStatusNoteSchema, args.statusNote);
        if (!parsedNote.success) throw new Error(parsedNote.error);
        data.statusNote = parsedNote.data;
      }

      if (args.rank !== undefined) {
        const parsedRank = parseInput(ProjectRankSchema, args.rank);
        if (!parsedRank.success) throw new Error(parsedRank.error);
        data.rank = parsedRank.data;
      }

      const project = await db.project.update({
        where: { id: args.id },
        data,
      });
      return { success: true, project };
    }

    case "reorder_projects": {
      const { items } = parseToolInput(ProjectReorderSchema, args);
      const res = unwrapService(
        await projectsService.reorderProjects(items, userId),
        "One or more projects were not found.",
        "Insufficient permission: reordering projects requires ADMIN on this project."
      );
      return { success: true, count: res.count };
    }

    case "delete_project": {
      const existingProject = await db.project.findUnique({ where: { id: args.id } });
      if (!existingProject) throw new Error(`Project with ID ${args.id} not found.`);
      await requireProjectRole(existingProject.id, userId, "OWNER", "deleting a project", `Project with ID ${args.id} not found.`);
      await deleteRowsAndAttachmentFiles({ card: { projectId: args.id } }, () => db.project.delete({ where: { id: args.id } }));
      return { success: true, deletedId: args.id };
    }

    case "list_columns": {
      const project = await db.project.findUnique({ where: { id: args.projectId } });
      if (!project || !(await verifyProjectAccess(project.id, userId, "VIEWER"))) throw new Error(`Project with ID ${args.projectId} not found.`);
      const columns = await db.column.findMany({
        where: { projectId: args.projectId },
        orderBy: { order: "asc" },
        include: { _count: { select: { cards: true } } },
      });
      return { success: true, columns };
    }

    case "create_column": {
      const project = await db.project.findUnique({ where: { id: args.projectId } });
      if (!project) throw new Error(`Project with ID ${args.projectId} not found.`);
      await requireProjectRole(project.id, userId, "ADMIN", "creating a column", `Project with ID ${args.projectId} not found.`);
      const parsed = parseColumnCreate({
        name: args.name,
        isDone: args.isDone,
        group: args.group,
        color: emptyToNull(args.color),
        description: emptyToNull(args.description),
      });
      if (!parsed.success) throw new Error(parsed.error);
      let order = args.order;
      if (order === undefined) {
        const lastCol = await db.column.findFirst({
          where: { projectId: args.projectId },
          orderBy: { order: "desc" },
        });
        order = lastCol ? lastCol.order + 1 : 0;
      }
      const column = await db.column.create({
        data: {
          projectId: args.projectId,
          name: parsed.data.name,
          order,
          isDone: parsed.isDone,
          group: parsed.group,
          color: parsed.data.color,
          description: parsed.data.description,
        },
      });
      return { success: true, column };
    }

    case "update_column": {
      const existingColumn = await db.column.findUnique({ where: { id: args.id } });
      if (!existingColumn) throw new Error(`Column with ID ${args.id} not found.`);
      await requireProjectRole(existingColumn.projectId, userId, "ADMIN", "updating a column", `Column with ID ${args.id} not found.`);
      const parsed = parseColumnUpdate(
        {
          name: args.name,
          order: args.order,
          isDone: args.isDone,
          group: args.group,
          color: emptyToNull(args.color),
          description: emptyToNull(args.description),
        },
        existingColumn.group
      );
      if (!parsed.success) throw new Error(parsed.error);

      const column = await db.$transaction(async (tx) => {
        const updatedColumn = await tx.column.update({
          where: { id: args.id },
          data: {
            name: parsed.data.name,
            order: parsed.data.order,
            isDone: parsed.isDone,
            group: parsed.group,
            color: parsed.data.color,
            description: parsed.data.description,
          },
        });

        if (parsed.isDone !== existingColumn.isDone) {
          if (parsed.isDone) {
            await tx.card.updateMany({
              where: { columnId: args.id, completedAt: null },
              data: { completedAt: new Date() },
            });
          } else {
            await tx.card.updateMany({
              where: { columnId: args.id },
              data: { completedAt: null },
            });
          }
        }
        return updatedColumn;
      });

      return { success: true, column };
    }

    case "delete_column": {
      const existingColumn = await db.column.findUnique({ where: { id: args.id } });
      if (!existingColumn) throw new Error(`Column with ID ${args.id} not found.`);
      await requireProjectRole(existingColumn.projectId, userId, "ADMIN", "deleting a column", `Column with ID ${args.id} not found.`);
      const lastColumn = await lastColumnError(existingColumn.projectId);
      if (lastColumn) throw new Error(lastColumn);
      await deleteRowsAndAttachmentFiles({ card: { columnId: args.id } }, () => db.column.delete({ where: { id: args.id } }));
      return { success: true, deletedId: args.id };
    }

    case "count_cards": {
      const validatedArgs = parseToolInput(McpCountCardsArgsSchema, args);
      const groupValidation = validateCardGroupBy(validatedArgs.groupBy);
      if (!groupValidation.success) throw new Error(groupValidation.error);
      const filterRes = buildCardWhere(validatedArgs, { project: { OR: accessibleProjectsFilter(userId) } });
      if (!filterRes.success) throw new Error(filterRes.error);
      const res = await countCards(filterRes.where, groupValidation.groupBy);
      return { success: true, count: res.count, ...(res.groups ? { groups: res.groups } : {}) };
    }

    case "list_cards": {
      const validatedArgs = parseToolInput(McpListCardsArgsSchema, args);
      const filterRes = buildCardWhere(validatedArgs, { project: { OR: accessibleProjectsFilter(userId) } });
      if (!filterRes.success) throw new Error(filterRes.error);

      if (validatedArgs.count === true) {
        const groupValidation = validateCardGroupBy(validatedArgs.groupBy);
        if (!groupValidation.success) throw new Error(groupValidation.error);
        const countRes = await countCards(filterRes.where, groupValidation.groupBy);
        return { success: true, count: countRes.count, ...(countRes.groups ? { groups: countRes.groups } : {}) };
      }

      let limit: number = DEFAULT_LIST_CARDS_LIMIT;
      if (typeof validatedArgs.limit === "number") {
        limit = Math.min(Math.max(1, Math.floor(validatedArgs.limit)), 100);
      } else if (validatedArgs.limit) {
        const parsed = parseInt(String(validatedArgs.limit), 10);
        if (!isNaN(parsed)) {
          limit = Math.min(Math.max(1, parsed), 100);
        }
      }

      const cursorVal = validatedArgs.cursor ?? validatedArgs.after;

      const sortRes = parseCardOrderBy(validatedArgs.orderBy, validatedArgs.orderDirection);
      if (!sortRes.success) throw new Error(sortRes.error);

      if (cursorVal && sortRes.sort.field !== "order") {
        throw new Error("Cursor pagination is only supported with orderBy=order");
      }

      const after = cursorVal ? decodeCardCursor(String(cursorVal)) : null;
      if (cursorVal && !after) throw new Error("Invalid cursor");

      const compact = parseOptionalBoolean(validatedArgs.compact, "compact") ?? false;
      const includeDescription = parseOptionalBoolean(validatedArgs.includeDescription, "includeDescription");
      const fields = parseCardFields(validatedArgs.fields, LIST_CARD_FIELDS);
      const includeOptions = buildListCardInclude({ compact, fields });
      const shapeOpts = { compact, includeDescription, fields };

      if (sortRes.sort.field === "priority") {
        const { cards, nextCursor } = await fetchCardsByPriority(
          filterRes.where,
          limit,
          sortRes.sort.direction,
          includeOptions
        );
        return { success: true, cards: cards.map((card) => shapeListCard(card, shapeOpts)), nextCursor };
      }

      const queryOptions: any = {
        ...cardPageQuery(filterRes.where, after, limit, sortRes.sort),
        ...(includeOptions ? { include: includeOptions } : {}),
      };

      const rows = await db.card.findMany(queryOptions);
      const { cards, nextCursor } = cardPage(rows, limit, sortRes.sort.field);
      return { success: true, cards: cards.map((card) => shapeListCard(card, shapeOpts)), nextCursor };
    }

    case "get_card": {
      const compact = parseOptionalBoolean(args.compact, "compact") ?? false;
      const includeComments = parseOptionalBoolean(args.includeComments, "includeComments");
      const includeDescription = parseOptionalBoolean(args.includeDescription, "includeDescription");
      const fields = parseCardFields(args.fields, DETAIL_CARD_FIELDS);
      const include = buildDetailCardInclude({ compact, includeComments, fields });
      const resolvedInclude = Object.keys(include).length > 0 ? include : undefined;

      const card = await db.card.findUnique({
        where: { id: args.id },
        include: resolvedInclude,
      });
      if (!card || !(await verifyProjectAccess(card.projectId, userId, "VIEWER"))) {
        throw new Error(`Card with ID ${args.id} not found.`);
      }
      return {
        success: true,
        card: shapeDetailCard(card, { compact, includeComments, includeDescription, fields }),
      };
    }

    case "get_card_by_identifier": {
      const clean = (args.identifier || "").trim();
      const lastDash = clean.lastIndexOf("-");
      if (lastDash === -1) {
        throw new Error(`Invalid identifier format '${clean}'. Expected KEY-NUMBER (e.g. OPM-42).`);
      }
      const key = clean.slice(0, lastDash).toUpperCase();
      const num = parseInt(clean.slice(lastDash + 1), 10);
      if (isNaN(num)) {
        throw new Error(`Invalid sequence number in identifier '${clean}'.`);
      }

      const compact = parseOptionalBoolean(args.compact, "compact") ?? false;
      const includeComments = parseOptionalBoolean(args.includeComments, "includeComments");
      const includeDescription = parseOptionalBoolean(args.includeDescription, "includeDescription");
      const fields = parseCardFields(args.fields, DETAIL_CARD_FIELDS);
      const include = buildDetailCardInclude({ compact, includeComments, fields });
      const resolvedInclude = Object.keys(include).length > 0 ? include : undefined;

      let card = await db.card.findFirst({
        where: { number: num, project: { key, OR: accessibleProjectsFilter(userId) } },
        include: resolvedInclude,
      });
      if (!card) {
        const movedId = await cardTransferService.findMovedCardId(key, num, {
          OR: accessibleProjectsFilter(userId),
        });
        if (movedId) {
          card = await db.card.findFirst({
            where: { id: movedId, project: { OR: accessibleProjectsFilter(userId) } },
            include: resolvedInclude,
          });
        }
      }

      if (!card) throw new Error(`Card with identifier '${clean}' not found.`);
      return {
        success: true,
        card: shapeDetailCard(card, { compact, includeComments, includeDescription, fields }),
      };
    }

    case "create_card": {
      const compact = parseOptionalBoolean(args.compact, "compact");
      const input = parseToolInput(CardCreateSchema, args, ["compact"]);
      const card = unwrapService(
        await cardsService.createCard(input, userId),
        `Project with ID ${input.projectId} not found.`,
        "Insufficient permission: creating a card requires MEMBER on this project."
      );
      return { success: true, card: await formatWriteCard(card, compact, true) };
    }

    case "update_card": {
      const compact = parseOptionalBoolean(args.compact, "compact");
      const input = parseToolInput(CardUpdateSchema, args, ["compact"]);
      const card = unwrapService(
        await cardsService.updateCard(args.id, input, userId),
        `Card with ID ${args.id} not found.`,
        "Insufficient permission: updating a card requires MEMBER on this project."
      );
      return { success: true, card: await formatWriteCard(card, compact, true) };
    }

    case "move_card": {
      const compact = parseOptionalBoolean(args.compact, "compact");
      const newOrder = typeof args.newOrder === "number" ? args.newOrder : 0;
      const card = unwrapService(
        await cardsService.moveCard(args.id, args.targetColumnId, newOrder, userId),
        `Card with ID ${args.id} not found.`,
        "Insufficient permission: moving a card requires MEMBER on this project."
      );
      return { success: true, card: await formatWriteCard(card, compact) };
    }

    case "move_card_to_project": {
      const compact = parseOptionalBoolean(args.compact, "compact");
      const res = await cardTransferService.moveCardToProject(args.id, args.targetProjectId, userId, {
        columnId: typeof args.targetColumnId === "string" ? args.targetColumnId : undefined,
      });
      if (!res.success && res.kind === "not_found" && res.error === "Target project not found") {
        throw new Error(`Project with ID ${args.targetProjectId} not found.`);
      }
      const result = unwrapService(
        res,
        `Card with ID ${args.id} not found.`,
        "Insufficient permission: moving a card to another project requires MEMBER on this project."
      );
      return {
        success: true,
        card: result.card ? await formatWriteCard(result.card, compact) : result.card,
        moved: result.moved,
      };
    }

    case "reorder_cards": {
      const { items } = parseToolInput(CardReorderSchema, args);
      unwrapService(
        await cardsService.reorderCards(items, userId),
        "One or more cards were not found.",
        "Insufficient permission: reordering cards requires MEMBER on this project."
      );
      return { success: true, count: items.length };
    }

    case "delete_card": {
      const existingCard = await db.card.findUnique({ where: { id: args.id } });
      if (!existingCard) throw new Error(`Card with ID ${args.id} not found.`);
      await requireProjectRole(existingCard.projectId, userId, "MEMBER", "deleting a card", `Card with ID ${args.id} not found.`);
      await deleteRowsAndAttachmentFiles({ cardId: args.id }, () => db.card.delete({ where: { id: args.id } }));
      return { success: true, deletedId: args.id };
    }

    case "archive_card": {
      const compact = parseOptionalBoolean(args.compact, "compact");
      const card = unwrapService(
        await cardsService.archiveCard(args.id, userId),
        `Card with ID ${args.id} not found.`,
        "Insufficient permission: archiving a card requires MEMBER on this project."
      );
      return { success: true, card: await formatWriteCard(card, compact) };
    }

    case "unarchive_card": {
      const compact = parseOptionalBoolean(args.compact, "compact");
      const card = unwrapService(
        await cardsService.unarchiveCard(args.id, userId),
        `Card with ID ${args.id} not found.`,
        "Insufficient permission: unarchiving a card requires MEMBER on this project."
      );
      return { success: true, card: await formatWriteCard(card, compact) };
    }

    case "add_comment": {
      const compact = parseOptionalBoolean(args.compact, "compact");
      if (!args.content || typeof args.content !== "string" || !args.content.trim()) {
        throw new Error("Comment content cannot be empty.");
      }
      const { addComment } = await import("@/lib/services/comments");
      const comment = unwrapService(
        await addComment(args.cardId, args.content, userId),
        `Card with ID ${args.cardId} not found.`,
        "Insufficient permission: adding a comment requires MEMBER on this project."
      );
      return { success: true, comment: compact ? toCompactComment(comment) : comment };
    }

    case "list_comments": {
      const { listComments } = await import("@/lib/services/comments");
      const res = await listComments(args.cardId, userId);
      if (!res.success) {
        throw new Error(res.error || `Card with ID ${args.cardId} not found.`);
      }
      return { success: true, comments: res.data };
    }

    case "list_card_activity": {
      const parentCard = await db.card.findUnique({ where: { id: args.cardId } });
      if (!parentCard || !(await verifyProjectAccess(parentCard.projectId, userId, "VIEWER"))) throw new Error(`Card with ID ${args.cardId} not found.`);
      const activities = await db.activity.findMany({
        where: { cardId: args.cardId },
        orderBy: { createdAt: "desc" },
      });
      return { success: true, activities };
    }

    case "update_comment": {
      const compact = parseOptionalBoolean(args.compact, "compact");
      const comment = unwrapService(
        await commentsService.updateComment(args.commentId, args.content, userId),
        `Comment with ID ${args.commentId} not found.`,
        "Insufficient permission: updating a comment requires MEMBER on this project."
      );
      return { success: true, comment: compact ? toCompactComment(comment) : comment };
    }

    case "add_card_relation": {
      const sourceCard = await db.card.findUnique({ where: { id: args.sourceCardId } });
      if (!sourceCard) throw new Error(`Card with ID ${args.sourceCardId} not found.`);
      await requireProjectRole(sourceCard.projectId, userId, "MEMBER", "adding a card relation", `Card with ID ${args.sourceCardId} not found.`);
      const targetCard = await db.card.findUnique({ where: { id: args.targetCardId } });
      if (!targetCard || !(await verifyProjectAccess(targetCard.projectId, userId, "VIEWER"))) throw new Error(`Card with ID ${args.targetCardId} not found.`);

      const res = await relationsService.addCardRelation(args.sourceCardId, args.targetCardId, args.type || "BLOCKS", userId);
      if (!res.success) throw new Error(res.error);
      const { id, sourceCardId, targetCardId, type, createdAt } = res.data!;
      return { success: true, relation: { id, sourceCardId, targetCardId, type, createdAt } };
    }

    case "remove_card_relation": {
      unwrapService(
        await relationsService.removeCardRelation(args.relationId, userId),
        `Card relation with ID ${args.relationId} not found.`,
        "Insufficient permission: removing a card relation requires MEMBER on this project."
      );
      return { success: true, deletedId: args.relationId };
    }

    case "get_card_relations": {
      const relations = unwrapService(
        await relationsService.getCardRelations(args.cardId, userId),
        `Card with ID ${args.cardId} not found.`
      );
      return { success: true, relations };
    }

    case "list_labels": {
      if (args.projectId && !(await verifyProjectAccess(args.projectId, userId, "VIEWER"))) {
        throw new Error(`Project with ID ${args.projectId} not found.`);
      }
      const where: any = {};
      if (args.projectId) where.OR = [{ projectId: args.projectId }, { userId: null, projectId: null }];
      else where.userId = userId;

      const labels = await db.label.findMany({
        where,
        orderBy: { name: "asc" },
      });
      return { success: true, labels };
    }

    case "create_label": {
      if (args.projectId) {
        await requireProjectRole(args.projectId, userId, "MEMBER", "creating a project label", `Project with ID ${args.projectId} not found.`);
      }
      const { parseLabelDetails } = await import("@/lib/validation/labels");
      const details = parseLabelDetails({ color: args.color || undefined, description: args.description });
      if (!details.success) throw new Error(details.error);
      const label = await createScopedLabel({
        name: args.name,
        color: details.data.color || "#3b82f6",
        description: details.data.description ?? null,
        projectId: args.projectId || null,
        userId: args.projectId ? null : userId,
      });
      return { success: true, label };
    }

    case "update_label": {
      const { updateLabel } = await import("@/lib/services/labels");
      const res = await updateLabel(
        args.id,
        { color: args.color, description: args.description },
        userId
      );
      if (!res.success) {
        if (res.kind === "forbidden") {
          throw new Error("Insufficient permission: updating a project label requires ADMIN on this project.");
        }
        throw new Error(res.error || "Failed to update label");
      }
      return { success: true, label: res.data };
    }

    case "list_card_types": {
      const typesProject = await db.project.findUnique({ where: { id: args.projectId } });
      if (!typesProject || !(await verifyProjectAccess(typesProject.id, userId, "VIEWER"))) throw new Error(`Project with ID ${args.projectId} not found.`);
      const cardTypes = await db.cardType.findMany({
        where: { projectId: args.projectId },
        orderBy: { name: "asc" },
      });
      return { success: true, cardTypes };
    }

    case "create_card_type": {
      const input = parseToolInput(CardTypeCreateSchema, args, ["projectId"]);
      const typesProject = await db.project.findUnique({ where: { id: args.projectId } });
      if (!typesProject) throw new Error(`Project with ID ${args.projectId} not found.`);
      await requireProjectRole(typesProject.id, userId, "ADMIN", "creating a card type", `Project with ID ${args.projectId} not found.`);
      const cardType = await db.cardType.create({
        data: {
          projectId: args.projectId,
          name: input.name,
          icon: input.icon || "Tag",
          color: input.color || "#6366f1",
        },
      });
      return { success: true, cardType };
    }

    case "update_card_type": {
      const input = parseToolInput(CardTypeUpdateSchema, args);
      const existingType = await db.cardType.findUnique({ where: { id: args.id } });
      if (!existingType) throw new Error(`Card type with ID ${args.id} not found.`);
      await requireProjectRole(existingType.projectId, userId, "ADMIN", "updating a card type", `Card type with ID ${args.id} not found.`);

      const cardType = await db.cardType.update({
        where: { id: args.id },
        data: input,
      });
      return { success: true, cardType };
    }

    case "delete_card_type": {
      const existingType = await db.cardType.findUnique({ where: { id: args.id } });
      if (!existingType) throw new Error(`Card type with ID ${args.id} not found.`);
      await requireProjectRole(existingType.projectId, userId, "ADMIN", "deleting a card type", `Card type with ID ${args.id} not found.`);
      await db.cardType.delete({ where: { id: args.id } });
      return { success: true };
    }

    case "add_attachment": {
      const buffer = Buffer.from(args.contentBase64, "base64");
      const { uploadAttachment } = await import("@/lib/services/attachments");
      const attachment = unwrapService(
        await uploadAttachment(
          {
            cardId: args.cardId,
            filename: args.filename,
            contentBuffer: buffer,
            mimeType: args.mimeType,
            uploadedBy: userId,
          },
          userId
        ),
        `Card with ID ${args.cardId} not found.`,
        "Insufficient permission: adding an attachment requires MEMBER on this project."
      );
      return { success: true, attachment };
    }

    case "list_attachments": {
      const attachmentsCard = await db.card.findUnique({ where: { id: args.cardId } });
      if (!attachmentsCard || !(await verifyProjectAccess(attachmentsCard.projectId, userId, "VIEWER"))) throw new Error(`Card with ID ${args.cardId} not found.`);
      const attachments = await db.attachment.findMany({
        where: { cardId: args.cardId },
        orderBy: { createdAt: "desc" },
      });
      return { success: true, attachments };
    }

    case "delete_attachment": {
      const { deleteAttachment } = await import("@/lib/services/attachments");
      unwrapService(
        await deleteAttachment(args.id, userId),
        `Attachment with ID ${args.id} not found.`,
        "Insufficient permission: deleting an attachment requires MEMBER on this project."
      );
      return { success: true, deletedId: args.id };
    }

    case "add_card_link": {
      const linkCard = await db.card.findUnique({ where: { id: args.cardId } });
      if (!linkCard) throw new Error(`Card with ID ${args.cardId} not found.`);
      await requireProjectRole(linkCard.projectId, userId, "MEMBER", "adding a card link", `Card with ID ${args.cardId} not found.`);
      const parsedUrl = SafeUrlSchema.safeParse(args.url);
      if (!parsedUrl.success) throw new Error(INVALID_LINK_URL_ERROR);
      const link = await db.cardLink.create({
        data: {
          cardId: args.cardId,
          url: parsedUrl.data,
          title: args.title || null,
        },
      });
      return { success: true, link };
    }

    case "remove_card_link": {
      const existingLink = await db.cardLink.findUnique({
        where: { id: args.linkId },
        include: { card: { select: { projectId: true } } },
      });
      if (!existingLink) throw new Error(`Card link with ID ${args.linkId} not found.`);
      await requireProjectRole(existingLink.card.projectId, userId, "MEMBER", "removing a card link", `Card link with ID ${args.linkId} not found.`);
      await db.cardLink.delete({ where: { id: args.linkId } });
      return { success: true, deletedId: args.linkId };
    }

    case "list_saved_views": {
      const viewsProject = await db.project.findUnique({ where: { id: args.projectId } });
      if (!viewsProject || !(await verifyProjectAccess(viewsProject.id, userId, "VIEWER"))) throw new Error(`Project with ID ${args.projectId} not found.`);
      const savedViews = await db.savedView.findMany({
        where: { projectId: args.projectId },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      });
      return { success: true, savedViews };
    }

    case "create_saved_view": {
      const viewsProject = await db.project.findUnique({ where: { id: args.projectId } });
      if (!viewsProject) throw new Error(`Project with ID ${args.projectId} not found.`);
      await requireProjectRole(viewsProject.id, userId, "MEMBER", "creating a saved view", `Project with ID ${args.projectId} not found.`);

      const input = parseToolInput(SavedViewCreateSchema, { ...args, filterJson: filterJsonArg(args.filterJson) });

      const savedView = await db.$transaction(
        async (tx) => {
          if (input.isDefault) {
            await tx.savedView.updateMany({
              where: { projectId: args.projectId, isDefault: true },
              data: { isDefault: false },
            });
          }

          return tx.savedView.create({
            data: {
              projectId: args.projectId,
              name: input.name,
              filterJson: input.filterJson || "{}",
              isDefault: !!input.isDefault,
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
      return { success: true, savedView };
    }

    case "update_saved_view": {
      const existing = await db.savedView.findUnique({ where: { id: args.id } });
      if (!existing) throw new Error(`Saved view with ID ${args.id} not found.`);
      await requireProjectRole(existing.projectId, userId, "MEMBER", "updating a saved view", `Saved view with ID ${args.id} not found.`);

      const data = parseToolInput(SavedViewUpdateSchema, { ...args, filterJson: filterJsonArg(args.filterJson) });

      const savedView = await db.$transaction(
        async (tx) => {
          if (data.isDefault) {
            const existing = await tx.savedView.findUnique({ where: { id: args.id } });
            if (existing) {
              await tx.savedView.updateMany({
                where: { projectId: existing.projectId, isDefault: true, id: { not: args.id } },
                data: { isDefault: false },
              });
            }
          }

          return tx.savedView.update({
            where: { id: args.id },
            data,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
      return { success: true, savedView };
    }

    case "delete_saved_view": {
      const existing = await db.savedView.findUnique({ where: { id: args.id } });
      if (!existing) throw new Error(`Saved view with ID ${args.id} not found.`);
      await requireProjectRole(existing.projectId, userId, "MEMBER", "deleting a saved view", `Saved view with ID ${args.id} not found.`);
      await db.savedView.delete({ where: { id: args.id } });
      return { success: true, deletedId: args.id };
    }

    default:
      throw new Error(`Unknown MCP tool: ${name}`);
  }
}

// Shared by the REST resources route, the JSON-RPC resources/read branch, and
// the stdio ReadResourceRequestSchema handler — all three fetch the exact same
// data (read-only, no revalidatePath), so the ownership scoping lives once here.
export async function readMcpResource(uri: string, userId: string) {
  if (uri === "opm://projects") {
    const projects = await db.project.findMany({
      where: { isArchived: false, OR: accessibleProjectsFilter(userId) },
      include: { _count: { select: { cards: true, columns: true } } },
    });
    return { uri, mimeType: "application/json", data: projects };
  }

  if (uri.startsWith("opm://projects/")) {
    const id = uri.replace("opm://projects/", "");
    const project = await loadProjectOverview(id, userId);
    if (!project) throw new Error(`Project resource '${id}' not found`);
    return { uri, mimeType: "application/json", data: project };
  }

  if (uri.startsWith("opm://cards/")) {
    const id = uri.replace("opm://cards/", "");
    const card = await db.card.findUnique({
      where: { id },
      include: {
        column: true,
        comments: true,
        links: true,
      },
    });
    if (!card || !(await verifyProjectAccess(card.projectId, userId, "VIEWER"))) {
      throw new Error(`Card resource '${id}' not found`);
    }
    return { uri, mimeType: "application/json", data: card };
  }

  throw new Error(`Resource non-existent: ${uri}`);
}

// `userId` pins the stdio server to one account (scripts/mcp-server.ts reads it
// from OPM_MCP_USER). Unpinned, the acting user is whatever `userId` argument
// the client sends.
export function createMcpServer(options: { userId?: string } = {}): Server {
  const actingUserId = (provided?: unknown) =>
    options.userId ?? requireUserId(typeof provided === "string" ? provided : undefined);

  const server = new Server(
    {
      name: "open-project-manager-mcp",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {},
      },
    }
  );

  // Tools Handlers
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: MCP_TOOLS };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    if (!isKnownMcpTool(name)) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${name}`);
    }
    try {
      const ctx = { userId: actingUserId(args?.userId) };
      const result = await executeMcpTool(name, args || {}, ctx);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `Error executing tool '${name}': ${publicErrorMessage(error, `tool ${name}`)}`,
          },
        ],
      };
    }
  });

  // Resources Handlers
  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    return { resources: MCP_RESOURCES };
  });

  server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => {
    return { resourceTemplates: MCP_RESOURCE_TEMPLATES };
  });

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const { uri } = request.params;
    const userId = actingUserId((request.params as { userId?: unknown }).userId);

    const resource = await readMcpResource(uri, userId).catch((error) => {
      throw isPublicError(error)
        ? new McpError(ErrorCode.InvalidParams, error.message)
        : new McpError(ErrorCode.InternalError, publicErrorMessage(error, `resource ${uri}`));
    });
    return {
      contents: [
        {
          uri: resource.uri,
          mimeType: resource.mimeType,
          text: JSON.stringify(resource.data, null, 2),
        },
      ],
    };
  });

  // Prompts Handlers
  server.setRequestHandler(ListPromptsRequestSchema, async () => {
    return {
      prompts: [
        {
          name: "summarize_project",
          description: "Generate a status report and task distribution summary for a project",
          arguments: [
            {
              name: "projectId",
              description: "Project ID to summarize",
              required: true,
            },
          ],
        },
        {
          name: "generate_task_breakdown",
          description: "Generate Kanban task card suggestions for a high-level feature",
          arguments: [
            {
              name: "featureTitle",
              description: "Title of feature to break down",
              required: true,
            },
          ],
        },
      ],
    };
  });

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    if (name === "summarize_project") {
      const userId = actingUserId(args?.userId);
      const projectId = args?.projectId;
      const summary = projectId ? await projectStatusSummary(projectId, userId) : null;
      if (!summary) {
        throw new Error(`Project with ID ${projectId} not found.`);
      }
      return {
        description: `Project Summary Prompt for ${summary.project.name}`,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Please analyze the current status of project '${summary.project.name}'. Card and point counts cover non-archived cards:\n${JSON.stringify(
                summary,
                null,
                2
              )}\nTo name specific high priority cards, call list_cards with projectId "${summary.project.id}" and priority HIGH or URGENT.\nProvide a bulleted sprint status report, total story points, and high priority risks.`,
            },
          },
        ],
      };
    }

    if (name === "generate_task_breakdown") {
      const featureTitle = args?.featureTitle || "New Feature";
      return {
        description: `Task Breakdown Prompt for feature: ${featureTitle}`,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Break down the feature '${featureTitle}' into 3 to 6 actionable Kanban cards with priority levels, estimated story points, and descriptions.`,
            },
          },
        ],
      };
    }

    throw new Error(`Unknown prompt name: ${name}`);
  });

  return server;
}

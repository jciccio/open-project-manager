import type { Prisma } from "@prisma/client";

export const LIST_CARD_FIELDS = [
  "id",
  "identifier",
  "projectId",
  "columnId",
  "column",
  "number",
  "title",
  "description",
  "priority",
  "points",
  "owner",
  "dueDate",
  "completedAt",
  "isArchived",
  "order",
  "parentId",
  "typeId",
  "type",
  "labels",
  "assignees",
  "parent",
  "children",
  "createdAt",
  "updatedAt",
  "_count",
] as const;

export const DETAIL_CARD_FIELDS = [
  ...LIST_CARD_FIELDS,
  "project",
  "comments",
  "links",
] as const;

export type ListCardField = (typeof LIST_CARD_FIELDS)[number];
export type DetailCardField = (typeof DETAIL_CARD_FIELDS)[number];

export function parseOptionalBoolean(value: unknown, fieldName: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean") return value;
  throw new Error(`${fieldName} must be a boolean.`);
}

export function parseCardFields<T extends string>(
  raw: unknown,
  allowed: readonly T[]
): T[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("fields must be a non-empty array of field names.");
  }

  const allowedSet = new Set<string>(allowed);
  const invalid: string[] = [];
  const result: T[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (typeof item !== "string" || !allowedSet.has(item)) {
      invalid.push(String(item));
    } else if (!seen.has(item)) {
      seen.add(item);
      result.push(item as T);
    }
  }

  if (invalid.length > 0) {
    throw new Error(
      `Invalid fields: ${invalid.join(", ")}. Allowed fields: ${allowed.join(", ")}.`
    );
  }

  return result;
}

export function buildListCardInclude(opts: {
  compact?: boolean;
  fields?: ListCardField[];
}): Prisma.CardInclude | undefined {
  if (opts.fields) {
    const set = new Set(opts.fields);
    const include: Prisma.CardInclude = {};
    if (set.has("identifier")) include.project = { select: { key: true } };
    if (set.has("column")) include.column = { select: { name: true, group: true } };
    if (set.has("type")) include.type = true;
    if (set.has("labels")) include.labels = { include: { label: true } };
    if (set.has("assignees")) {
      include.assignees = { include: { user: { select: { id: true, name: true, email: true } } } };
    }
    if (set.has("parent")) include.parent = { select: { id: true, number: true, title: true } };
    if (set.has("children")) {
      include.children = { select: { id: true, number: true, title: true, completedAt: true } };
    }
    if (set.has("_count")) include._count = { select: { comments: true } };
    return Object.keys(include).length > 0 ? include : undefined;
  }

  if (opts.compact) {
    return {
      project: { select: { key: true } },
      column: { select: { name: true, group: true } },
      _count: { select: { comments: true } },
    };
  }

  return {
    column: { select: { name: true, group: true } },
    type: true,
    labels: { include: { label: true } },
    assignees: { include: { user: { select: { id: true, name: true, email: true } } } },
    parent: { select: { id: true, number: true, title: true } },
    children: { select: { id: true, number: true, title: true, completedAt: true } },
    _count: { select: { comments: true } },
  };
}

function cardIdentifier(card: Record<string, any>): string | undefined {
  if (typeof card.identifier === "string") return card.identifier;
  if (card.project?.key && typeof card.number === "number") {
    return `${card.project.key}-${card.number}`;
  }
  return undefined;
}

function projectCardFields(card: Record<string, any>, fields: readonly string[]): Record<string, unknown> {
  const identifier = cardIdentifier(card);
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    if (field === "identifier") {
      if (identifier !== undefined) out.identifier = identifier;
    } else if (field in card) {
      out[field] = card[field];
    }
  }
  return out;
}

export function shapeListCard(
  card: Record<string, any>,
  opts: {
    compact?: boolean;
    includeDescription?: boolean;
    fields?: ListCardField[];
  }
): Record<string, unknown> {
  if (opts.fields) {
    return projectCardFields(card, opts.fields);
  }

  if (opts.compact) {
    const identifier = cardIdentifier(card);
    const out: Record<string, unknown> = {
      id: card.id,
      ...(identifier ? { identifier } : {}),
      projectId: card.projectId,
      columnId: card.columnId,
      column: card.column,
      number: card.number,
      title: card.title,
      priority: card.priority,
      points: card.points,
      owner: card.owner,
      dueDate: card.dueDate,
      completedAt: card.completedAt,
      isArchived: card.isArchived,
      order: card.order,
      parentId: card.parentId,
      typeId: card.typeId,
      updatedAt: card.updatedAt,
      _count: card._count,
    };
    if (opts.includeDescription === true) {
      out.description = card.description;
    }
    return out;
  }

  if (opts.includeDescription === false) {
    const { description: _omitted, ...rest } = card;
    void _omitted;
    return rest;
  }

  return card;
}

export function buildDetailCardInclude(opts: {
  compact?: boolean;
  includeComments?: boolean;
  fields?: DetailCardField[];
}): Prisma.CardInclude {
  if (opts.fields) {
    const set = new Set(opts.fields);
    const include: Prisma.CardInclude = {};
    if (set.has("project")) {
      include.project = true;
    } else if (set.has("identifier")) {
      include.project = { select: { key: true } };
    }
    if (set.has("column")) include.column = true;
    if (set.has("type")) include.type = true;
    if (set.has("labels")) include.labels = { include: { label: true } };
    if (set.has("comments")) include.comments = { orderBy: { createdAt: "desc" } };
    if (set.has("assignees")) {
      include.assignees = { include: { user: { select: { id: true, name: true, email: true } } } };
    }
    if (set.has("parent")) include.parent = { select: { id: true, number: true, title: true } };
    if (set.has("children")) {
      include.children = { select: { id: true, number: true, title: true, completedAt: true } };
    }
    if (set.has("links")) include.links = true;
    if (set.has("_count")) include._count = { select: { comments: true } };
    return include;
  }

  if (opts.compact) {
    return {
      project: { select: { key: true } },
      column: { select: { id: true, name: true, group: true, isDone: true } },
      _count: { select: { comments: true } },
      ...(opts.includeComments === true ? { comments: { orderBy: { createdAt: "desc" } } } : {}),
    };
  }

  const includeComments = opts.includeComments !== false;
  return {
    column: true,
    project: true,
    type: true,
    labels: { include: { label: true } },
    ...(includeComments
      ? { comments: { orderBy: { createdAt: "desc" } } }
      : { _count: { select: { comments: true } } }),
    assignees: { include: { user: { select: { id: true, name: true, email: true } } } },
    parent: { select: { id: true, number: true, title: true } },
    children: { select: { id: true, number: true, title: true, completedAt: true } },
    links: true,
  };
}

export function shapeDetailCard(
  card: Record<string, any>,
  opts: {
    compact?: boolean;
    includeComments?: boolean;
    includeDescription?: boolean;
    fields?: DetailCardField[];
  }
): Record<string, unknown> {
  if (opts.fields) {
    return projectCardFields(card, opts.fields);
  }

  const identifier = cardIdentifier(card);
  if (opts.compact) {
    const out: Record<string, unknown> = {
      id: card.id,
      ...(identifier ? { identifier } : {}),
      projectId: card.projectId,
      columnId: card.columnId,
      column: card.column,
      number: card.number,
      title: card.title,
      priority: card.priority,
      points: card.points,
      owner: card.owner,
      dueDate: card.dueDate,
      completedAt: card.completedAt,
      isArchived: card.isArchived,
      order: card.order,
      parentId: card.parentId,
      typeId: card.typeId,
      updatedAt: card.updatedAt,
      _count: card._count,
    };
    if (opts.includeDescription === true) out.description = card.description;
    if (opts.includeComments === true) out.comments = card.comments;
    return out;
  }

  const out: Record<string, unknown> = {
    ...card,
    ...(identifier ? { identifier } : {}),
  };
  if (opts.includeDescription === false) {
    delete out.description;
  }
  if (opts.includeComments === false) {
    delete out.comments;
  }
  return out;
}

export function toCompactWriteCard(card: Record<string, any>, projectKey?: string | null) {
  const identifier =
    typeof card.identifier === "string"
      ? card.identifier
      : projectKey && typeof card.number === "number"
      ? `${projectKey}-${card.number}`
      : undefined;

  return {
    id: card.id,
    ...(identifier ? { identifier } : {}),
    projectId: card.projectId,
    columnId: card.columnId,
    number: card.number,
    title: card.title,
    updatedAt: card.updatedAt,
  };
}

export function toCompactComment(comment: Record<string, any>) {
  return {
    id: comment.id,
    cardId: comment.cardId,
    createdAt: comment.createdAt,
  };
}

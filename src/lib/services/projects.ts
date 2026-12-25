import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { deleteRowsAndAttachmentFiles } from "@/lib/attachmentCleanup";
import { safeRevalidatePath } from "@/lib/revalidate";
import { DEFAULT_CARD_TYPES } from "@/lib/cardTypeDefaults";
import { DEFAULT_PROJECT_COLUMNS } from "@/lib/columnGroups";
import { triggerWebhooks } from "@/lib/webhooks";
import { generateProjectKey } from "@/lib/projectKey";
import { parseInput } from "@/lib/validation/errors";
import {
  ProjectNameSchema,
  ProjectRankSchema,
  ProjectReorderSchema,
  ProjectSortApiSchema,
  ProjectStatusFilterApiSchema,
  ProjectStatusNoteSchema,
  ProjectStatusSchema,
  ProjectVisibilitySchema,
  type ProjectSortApi,
  type ProjectStatusApiFilter,
} from "@/lib/validation/projects";
import { accessDenial, getProjectAccess } from "@/lib/permissions";
import { viewableProjectIds } from "@/lib/services/relations";
import { isHexColor, INVALID_COLOR_ERROR } from "@/lib/colors";
import type { ServiceErrorKind } from "@/lib/services/result";

export interface GetProjectsOptions {
  isArchived?: boolean;
  status?: ProjectStatusApiFilter;
  sort?: ProjectSortApi;
}

export function buildProjectOrderBy(sort?: ProjectSortApi): Prisma.ProjectOrderByWithRelationInput[] {
  if (sort === "rank" || sort === "manual") {
    return [{ rank: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }];
  }
  if (sort === "name") {
    return [{ name: "asc" }, { createdAt: "desc" }];
  }
  return [{ createdAt: "desc" }];
}

export async function getProjects(userId: string, options: boolean | GetProjectsOptions = false) {
  try {
    const opts: GetProjectsOptions =
      typeof options === "boolean" ? { isArchived: options } : options;

    let statusWhere: Prisma.ProjectWhereInput;
    if (opts.status !== undefined) {
      const parsedStatus = parseInput(ProjectStatusFilterApiSchema, opts.status);
      if (!parsedStatus.success) {
        return { success: false, error: parsedStatus.error, kind: "invalid" as ServiceErrorKind };
      }
      if (parsedStatus.data === "ALL") {
        statusWhere = {};
      } else if (parsedStatus.data === "ARCHIVED") {
        statusWhere = { isArchived: true };
      } else {
        statusWhere = { status: parsedStatus.data, isArchived: false };
      }
    } else {
      statusWhere = { isArchived: opts.isArchived ?? false };
    }

    let orderBy: Prisma.ProjectOrderByWithRelationInput[] = [{ createdAt: "desc" }];
    if (opts.sort !== undefined) {
      const parsedSort = parseInput(ProjectSortApiSchema, opts.sort);
      if (!parsedSort.success) {
        return { success: false, error: parsedSort.error, kind: "invalid" as ServiceErrorKind };
      }
      orderBy = buildProjectOrderBy(parsedSort.data);
    }

    const projects = await db.project.findMany({
      where: {
        OR: [
          { userId },
          { members: { some: { userId } } },
        ],
        ...statusWhere,
      },
      orderBy,
      include: {
        members: {
          select: {
            userId: true,
            role: true,
          },
        },
        _count: {
          select: {
            cards: true,
            columns: true,
            members: true,
          },
        },
      },
    });

    const archivedCount = await db.project.count({
      where: {
        OR: [
          { userId },
          { members: { some: { userId } } },
        ],
        isArchived: true,
      },
    });

    return { success: true, data: projects, archivedCount };
  } catch (error) {
    console.error("Error fetching projects:", error);
    return { success: false, error: "Failed to fetch projects", kind: "internal" as ServiceErrorKind };
  }
}

export async function getProjectById(id: string, userId: string) {
  try {
    const access = await getProjectAccess(id, userId, "VIEWER");
    if (!access.hasAccess) {
      return { success: false, error: "Project not found or access denied", kind: access.role ? "forbidden" : "not_found" as ServiceErrorKind };
    }

    const project = await db.project.findUnique({
      where: { id },
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
          orderBy: { createdAt: "asc" },
        },
        savedViews: {
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        },
        cardTypes: {
          orderBy: { name: "asc" },
        },
        columns: {
          orderBy: { order: "asc" },
          include: {
            cards: {
              where: { isArchived: false },
              orderBy: { order: "asc" },
              include: {
                type: true,
                labels: {
                  include: {
                    label: true,
                  },
                },
                comments: {
                  orderBy: { createdAt: "desc" },
                  include: {
                    authorUser: {
                      select: { id: true, name: true, email: true },
                    },
                  },
                },
                activities: {
                  orderBy: { createdAt: "desc" },
                },
                links: true,
                assignees: {
                  include: { user: { select: { id: true, name: true, email: true } } },
                },
                incomingRelations: {
                  include: {
                    sourceCard: {
                      include: {
                        column: true,
                        project: true,
                      },
                    },
                  },
                },
                outgoingRelations: {
                  include: {
                    targetCard: {
                      include: {
                        column: true,
                        project: true,
                      },
                    },
                  },
                },
                parent: {
                  select: {
                    id: true,
                    number: true,
                    title: true,
                    columnId: true,
                  },
                },
                children: {
                  where: { isArchived: false },
                  orderBy: { order: "asc" },
                  select: {
                    id: true,
                    number: true,
                    title: true,
                    dueDate: true,
                    completedAt: true,
                    columnId: true,
                    column: {
                      select: {
                        id: true,
                        name: true,
                        isDone: true,
                      },
                    },
                    assignees: {
                      include: {
                        user: { select: { id: true, name: true, email: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!project) {
      return { success: false, error: "Project not found or access denied", kind: "not_found" as ServiceErrorKind };
    }

    const cards = project.columns.flatMap((column) => column.cards);
    const viewable = await viewableProjectIds(
      cards.flatMap((card) => [
        ...card.incomingRelations.map((r) => r.sourceCard.projectId),
        ...card.outgoingRelations.map((r) => r.targetCard.projectId),
      ]),
      userId
    );
    for (const card of cards) {
      card.incomingRelations = card.incomingRelations.filter((r) => viewable.has(r.sourceCard.projectId));
      card.outgoingRelations = card.outgoingRelations.filter((r) => viewable.has(r.targetCard.projectId));
    }

    return { success: true, data: { ...project, currentUserRole: access.role } };
  } catch (error) {
    console.error(`Error fetching project ${id}:`, error);
    return { success: false, error: "Failed to fetch project details", kind: "internal" as ServiceErrorKind };
  }
}

export async function getProjectBoard(id: string, userId: string) {
  try {
    const access = await getProjectAccess(id, userId, "VIEWER");
    if (!access.hasAccess) {
      return { success: false, error: "Project not found or access denied", kind: (access.role ? "forbidden" : "not_found") as ServiceErrorKind };
    }

    const project = await db.project.findUnique({
      where: { id },
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
          orderBy: { createdAt: "asc" },
        },
        savedViews: {
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        },
        cardTypes: {
          orderBy: { name: "asc" },
        },
        columns: {
          orderBy: { order: "asc" },
          include: {
            cards: {
              where: { isArchived: false },
              orderBy: { order: "asc" },
              include: {
                type: true,
                labels: {
                  include: {
                    label: true,
                  },
                },
                _count: {
                  select: {
                    comments: true,
                  },
                },
                links: true,
                activities: {
                  where: { type: "moved" },
                  select: { id: true, type: true, fromValue: true, toValue: true, createdAt: true },
                },
                assignees: {
                  include: { user: { select: { id: true, name: true, email: true } } },
                },
                incomingRelations: {
                  include: {
                    sourceCard: {
                      select: {
                        id: true,
                        number: true,
                        title: true,
                        columnId: true,
                        column: {
                          select: {
                            id: true,
                            name: true,
                            isDone: true,
                            group: true,
                          },
                        },
                        project: {
                          select: {
                            id: true,
                            key: true,
                            name: true,
                          },
                        },
                      },
                    },
                  },
                },
                outgoingRelations: {
                  include: {
                    targetCard: {
                      select: {
                        id: true,
                        number: true,
                        title: true,
                        columnId: true,
                        column: {
                          select: {
                            id: true,
                            name: true,
                            isDone: true,
                            group: true,
                          },
                        },
                        project: {
                          select: {
                            id: true,
                            key: true,
                            name: true,
                          },
                        },
                      },
                    },
                  },
                },
                parent: {
                  select: {
                    id: true,
                    number: true,
                    title: true,
                    columnId: true,
                  },
                },
                children: {
                  where: { isArchived: false },
                  orderBy: { order: "asc" },
                  select: {
                    id: true,
                    number: true,
                    title: true,
                    dueDate: true,
                    completedAt: true,
                    columnId: true,
                    column: {
                      select: {
                        id: true,
                        name: true,
                        isDone: true,
                      },
                    },
                    assignees: {
                      include: {
                        user: { select: { id: true, name: true, email: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!project) {
      return { success: false, error: "Project not found or access denied", kind: "not_found" as ServiceErrorKind };
    }

    const cards = project.columns.flatMap((column) => column.cards);
    const viewable = await viewableProjectIds(
      cards.flatMap((card) => [
        ...card.incomingRelations.map((r) => r.sourceCard.project.id),
        ...card.outgoingRelations.map((r) => r.targetCard.project.id),
      ]),
      userId
    );
    for (const card of cards) {
      card.incomingRelations = card.incomingRelations.filter((r) => viewable.has(r.sourceCard.project.id));
      card.outgoingRelations = card.outgoingRelations.filter((r) => viewable.has(r.targetCard.project.id));
    }

    return { success: true, data: { ...project, currentUserRole: access.role } };
  } catch (error) {
    console.error(`Error fetching project board ${id}:`, error);
    return { success: false, error: "Failed to fetch project board details", kind: "internal" as const };
  }
}

export async function createProject(
  data: { name: string; description?: string; color?: string; key?: string; visibility?: string },
  userId: string
) {
  try {
    const name = parseInput(ProjectNameSchema, data.name);
    if (!name.success) {
      return { success: false, error: name.error, kind: "invalid" as ServiceErrorKind };
    }
    if (data.color !== undefined && !isHexColor(data.color)) {
      return { success: false, error: INVALID_COLOR_ERROR, kind: "invalid" as ServiceErrorKind };
    }
    const visibility = parseInput(ProjectVisibilitySchema, data.visibility ?? "PRIVATE");
    if (!visibility.success) {
      return { success: false, error: visibility.error, kind: "invalid" as ServiceErrorKind };
    }

    const projectKey = await generateProjectKey(name.data, data.key, userId);

    const project = await db.project.create({
      data: {
        userId,
        name: name.data,
        key: projectKey,
        description: data.description,
        color: data.color || "#6366f1",
        visibility: visibility.data,
        columns: {
          create: DEFAULT_PROJECT_COLUMNS.map((column) => ({ ...column })),
        },
        cardTypes: {
          create: DEFAULT_CARD_TYPES,
        },
        members: {
          create: {
            userId,
            role: "OWNER",
          },
        },
      },
    });

    triggerWebhooks(project.id, "project_created", {
      project: {
        id: project.id,
        name: project.name,
        key: project.key,
        description: project.description,
        color: project.color,
      },
    });

    safeRevalidatePath("/");
    return { success: true, data: project };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { success: false, error: "A project with that key already exists", kind: "conflict" as ServiceErrorKind };
    }
    console.error("Error creating project:", error);
    return { success: false, error: "Failed to create project", kind: "internal" as ServiceErrorKind };
  }
}

export async function updateProject(
  id: string,
  data: {
    name?: string;
    description?: string | null;
    color?: string;
    visibility?: string;
    status?: string;
    statusNote?: string | null;
    rank?: number | null;
  },
  userId: string
) {
  try {
    const name = data.name === undefined ? undefined : parseInput(ProjectNameSchema, data.name);
    if (name && !name.success) {
      return { success: false, error: name.error, kind: "invalid" as ServiceErrorKind };
    }
    if (data.color !== undefined && !isHexColor(data.color)) {
      return { success: false, error: INVALID_COLOR_ERROR, kind: "invalid" as ServiceErrorKind };
    }
    const visibility = data.visibility === undefined ? undefined : parseInput(ProjectVisibilitySchema, data.visibility);
    if (visibility && !visibility.success) {
      return { success: false, error: visibility.error, kind: "invalid" as ServiceErrorKind };
    }
    const status = data.status === undefined ? undefined : parseInput(ProjectStatusSchema, data.status);
    if (status && !status.success) {
      return { success: false, error: status.error, kind: "invalid" as ServiceErrorKind };
    }
    const statusNote =
      data.statusNote === undefined ? undefined : parseInput(ProjectStatusNoteSchema, data.statusNote);
    if (statusNote && !statusNote.success) {
      return { success: false, error: statusNote.error, kind: "invalid" as ServiceErrorKind };
    }
    const rank = data.rank === undefined ? undefined : parseInput(ProjectRankSchema, data.rank);
    if (rank && !rank.success) {
      return { success: false, error: rank.error, kind: "invalid" as ServiceErrorKind };
    }

    const access = await getProjectAccess(id, userId, "ADMIN");
    if (!access.hasAccess) {
      return { success: false, error: "Project not found or access denied", kind: access.role ? "forbidden" : "not_found" as ServiceErrorKind };
    }

    if (data.visibility !== undefined && !access.isOwner) {
      return { success: false, error: "Only the project owner can change project visibility", kind: "forbidden" as ServiceErrorKind };
    }

    const resolvedStatus: { status?: string; isArchived?: boolean } =
      status !== undefined
        ? { status: status.data, isArchived: status.data === "ARCHIVED" }
        : {};

    const project = await db.project.update({
      where: { id },
      data: {
        name: name?.data,
        description: data.description,
        color: data.color,
        visibility: visibility?.data,
        status: resolvedStatus.status,
        isArchived: resolvedStatus.isArchived,
        statusNote: statusNote !== undefined ? statusNote.data : undefined,
        rank: rank !== undefined ? rank.data : undefined,
      },
    });

    safeRevalidatePath("/");
    safeRevalidatePath("/archived");
    safeRevalidatePath(`/projects/${id}`);
    return { success: true, data: project };
  } catch (error) {
    console.error(`Error updating project ${id}:`, error);
    return { success: false, error: "Failed to update project", kind: "internal" as ServiceErrorKind };
  }
}

export async function archiveProject(id: string, userId: string) {
  try {
    const access = await getProjectAccess(id, userId, "ADMIN");
    if (!access.hasAccess) {
      return { success: false, error: "Project not found or access denied", kind: access.role ? "forbidden" : "not_found" as ServiceErrorKind };
    }

    const project = await db.project.update({
      where: { id },
      data: { isArchived: true, status: "ARCHIVED" },
    });

    safeRevalidatePath("/");
    safeRevalidatePath("/archived");
    safeRevalidatePath(`/projects/${id}`);
    return { success: true, data: project };
  } catch (error) {
    console.error(`Error archiving project ${id}:`, error);
    return { success: false, error: "Failed to archive project", kind: "internal" as ServiceErrorKind };
  }
}

export async function unarchiveProject(id: string, userId: string) {
  try {
    const access = await getProjectAccess(id, userId, "ADMIN");
    if (!access.hasAccess) {
      return { success: false, error: "Project not found or access denied", kind: access.role ? "forbidden" : "not_found" as ServiceErrorKind };
    }

    const project = await db.project.update({
      where: { id },
      data: { isArchived: false, status: "ACTIVE" },
    });

    safeRevalidatePath("/");
    safeRevalidatePath("/archived");
    safeRevalidatePath(`/projects/${id}`);
    return { success: true, data: project };
  } catch (error) {
    console.error(`Error unarchiving project ${id}:`, error);
    return { success: false, error: "Failed to restore project", kind: "internal" as ServiceErrorKind };
  }
}

export async function deleteProject(id: string, userId: string) {
  try {
    const access = await getProjectAccess(id, userId, "OWNER");
    if (!access.hasAccess) {
      return { success: false, error: "Project not found or access denied", kind: access.role ? "forbidden" : "not_found" as ServiceErrorKind };
    }

    await deleteRowsAndAttachmentFiles({ card: { projectId: id } }, () =>
      db.project.delete({
        where: { id },
      })
    );

    safeRevalidatePath("/");
    safeRevalidatePath("/archived");
    return { success: true };
  } catch (error) {
    console.error(`Error deleting project ${id}:`, error);
    return { success: false, error: "Failed to delete project", kind: "internal" as ServiceErrorKind };
  }
}

export interface ProjectReorderItem {
  id: string;
  rank: number | null;
}

export async function reorderProjects(rawItems: ProjectReorderItem[], userId: string) {
  try {
    const parsed = parseInput(ProjectReorderSchema, { items: rawItems });
    if (!parsed.success) return parsed;
    const { items } = parsed.data;

    const projectIds = items.map((item) => item.id);
    if (new Set(projectIds).size !== projectIds.length) {
      return { success: false, error: "Duplicate project IDs in reorder items", kind: "invalid" as ServiceErrorKind };
    }

    const existingProjects = await db.project.findMany({
      where: { id: { in: projectIds } },
      select: { id: true },
    });

    if (existingProjects.length !== projectIds.length) {
      return { success: false, error: "Project not found or access denied", kind: "not_found" as ServiceErrorKind };
    }

    for (const project of existingProjects) {
      const denied = await accessDenial(project.id, userId, "ADMIN");
      if (denied) {
        return { success: false, error: "Project not found or access denied", kind: denied as ServiceErrorKind };
      }
    }

    await db.$transaction(
      items.map((item) =>
        db.project.update({
          where: { id: item.id },
          data: { rank: item.rank },
        })
      )
    );

    safeRevalidatePath("/");
    return { success: true, data: { count: items.length } };
  } catch (error) {
    console.error("Error reordering projects:", error);
    return { success: false, error: "Failed to reorder projects", kind: "internal" as ServiceErrorKind };
  }
}

import { z } from "zod";
import type { ProjectVisibility } from "@/lib/permissions";

export const MAX_PROJECT_NAME_LENGTH = 200;
export const MAX_PROJECT_STATUS_NOTE_LENGTH = 200;
export const MAX_PROJECT_RANK = 1_000_000;
export const MAX_PROJECT_REORDER_ITEMS = 500;

export const PROJECT_NAME_REQUIRED_ERROR = "Project name is required";

export const ProjectNameSchema = z
  .string({ error: PROJECT_NAME_REQUIRED_ERROR })
  .trim()
  .min(1, PROJECT_NAME_REQUIRED_ERROR)
  .max(MAX_PROJECT_NAME_LENGTH, `Project name must be ${MAX_PROJECT_NAME_LENGTH} characters or fewer`);

export const PROJECT_VISIBILITIES = ["PRIVATE", "INTERNAL"] as const satisfies readonly ProjectVisibility[];

export const ProjectVisibilitySchema = z.enum(PROJECT_VISIBILITIES);

export const PROJECT_STATUSES = ["ACTIVE", "MAINTENANCE", "ARCHIVED"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_FILTERS_API = ["ACTIVE", "MAINTENANCE", "ARCHIVED", "ALL"] as const;
export type ProjectStatusApiFilter = (typeof PROJECT_STATUS_FILTERS_API)[number];

export const ProjectStatusSchema = z.preprocess(
  (val) => (typeof val === "string" ? val.trim().toUpperCase() : val),
  z.enum(PROJECT_STATUSES, {
    error: `Status must be one of: ${PROJECT_STATUSES.join(", ")}`,
  })
);

export const ProjectStatusFilterApiSchema = z.preprocess(
  (val) => (typeof val === "string" ? val.trim().toUpperCase() : val),
  z.enum(PROJECT_STATUS_FILTERS_API, {
    error: `Status filter must be one of: ${PROJECT_STATUS_FILTERS_API.join(", ")}`,
  })
);

export const ProjectStatusNoteSchema = z
  .string()
  .trim()
  .max(
    MAX_PROJECT_STATUS_NOTE_LENGTH,
    `Status note must be ${MAX_PROJECT_STATUS_NOTE_LENGTH} characters or fewer`
  )
  .transform((value) => (value === "" ? null : value))
  .nullable();

export function resolveProjectStatusUpdate(input: {
  status?: ProjectStatus;
  isArchived?: boolean;
  currentStatus?: string | null;
}): { ok: true; status?: ProjectStatus; isArchived?: boolean } | { ok: false; error: string } {
  const { status, isArchived, currentStatus } = input;
  if (status !== undefined && isArchived !== undefined) {
    if ((status === "ARCHIVED") !== isArchived) {
      return {
        ok: false,
        error: "Conflicting status and isArchived values: ARCHIVED requires isArchived=true and non-ARCHIVED requires isArchived=false",
      };
    }
    return { ok: true, status, isArchived };
  }
  if (status !== undefined) {
    return { ok: true, status, isArchived: status === "ARCHIVED" };
  }
  if (isArchived !== undefined) {
    if (isArchived) {
      return { ok: true, status: "ARCHIVED", isArchived: true };
    }
    return {
      ok: true,
      status: currentStatus === "MAINTENANCE" ? "MAINTENANCE" : "ACTIVE",
      isArchived: false,
    };
  }
  return { ok: true };
}

export const ProjectRankSchema = z
  .number({ error: "Rank must be an integer or null" })
  .int("Rank must be an integer")
  .min(0, "Rank must be 0 or greater")
  .max(MAX_PROJECT_RANK, `Rank must be ${MAX_PROJECT_RANK} or fewer`)
  .nullable();

export const ProjectReorderSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        id: z.string().min(1, "Project ID is required"),
        rank: ProjectRankSchema,
      })
    )
    .min(1, "At least one project item is required")
    .max(MAX_PROJECT_REORDER_ITEMS),
});

export const PROJECT_SORTS_API = ["created", "rank", "manual", "name"] as const;
export type ProjectSortApi = (typeof PROJECT_SORTS_API)[number];

export const ProjectSortApiSchema = z.preprocess(
  (val) => (typeof val === "string" ? val.trim().toLowerCase() : val),
  z.enum(PROJECT_SORTS_API, {
    error: `Sort must be one of: ${PROJECT_SORTS_API.join(", ")}`,
  })
);

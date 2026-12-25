import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createTestUser, cleanupTestUser } from "@/test/helpers";
import {
  archiveProject,
  createProject,
  getProjects,
  unarchiveProject,
  updateProject,
} from "@/lib/services/projects";
import { createCard, updateCard } from "@/lib/services/cards";
import { executeMcpTool } from "@/mcp/core";
import { GET as getProjectsRoute } from "@/app/api/v1/projects/route";
import { PUT as updateProjectRoute } from "@/app/api/v1/projects/[id]/route";

vi.mock("@/lib/webhooks", () => ({ triggerWebhooks: vi.fn() }));

describe("Project maintenance mode (#367)", () => {
  let ownerId: string;
  let ownerToken: string;
  let adminId: string;
  let memberId: string;
  let activeProjectId: string;
  let maintProjectId: string;
  let archivedProjectId: string;
  let maintColId: string;

  beforeEach(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const owner = await createTestUser(`maint-owner-${suffix}`);
    ownerId = owner.user.id;
    ownerToken = owner.token;
    adminId = (await createTestUser(`maint-admin-${suffix}`)).user.id;
    memberId = (await createTestUser(`maint-member-${suffix}`)).user.id;

    const p1 = await createProject({ name: "Active App", key: "ACT" }, ownerId);
    activeProjectId = p1.data!.id;

    const p2 = await createProject({ name: "Legacy App", key: "LEG" }, ownerId);
    maintProjectId = p2.data!.id;
    const cols = await db.column.findMany({ where: { projectId: maintProjectId }, orderBy: { order: "asc" } });
    maintColId = cols[0].id;

    const p3 = await createProject({ name: "Old App", key: "OLD" }, ownerId);
    archivedProjectId = p3.data!.id;
    await archiveProject(archivedProjectId, ownerId);

    await db.projectMember.create({ data: { projectId: maintProjectId, userId: adminId, role: "ADMIN" } });
    await db.projectMember.create({ data: { projectId: maintProjectId, userId: memberId, role: "MEMBER" } });
  });

  afterEach(async () => {
    await cleanupTestUser(ownerId);
    await cleanupTestUser(adminId);
    await cleanupTestUser(memberId);
  });

  it("lets a project ADMIN toggle maintenance mode and status note, while rejecting MEMBER", async () => {
    const memberDenied = await updateProject(maintProjectId, { status: "MAINTENANCE" }, memberId);
    expect(memberDenied.success).toBe(false);
    expect(memberDenied.kind).toBe("forbidden");

    const updated = await updateProject(
      maintProjectId,
      { status: "maintenance", statusNote: "App only; site content stays active" },
      adminId
    );
    expect(updated.success).toBe(true);
    expect(updated.data?.status).toBe("MAINTENANCE");
    expect(updated.data?.isArchived).toBe(false);
    expect(updated.data?.statusNote).toBe("App only; site content stays active");

    // Cards in a maintenance project remain fully editable by MEMBER
    const createdCard = await createCard(
      { projectId: maintProjectId, columnId: maintColId, title: "Bug fix in maintenance" },
      memberId
    );
    expect(createdCard.success).toBe(true);
    const editedCard = await updateCard(createdCard.data!.id, { title: "Updated bug fix" }, memberId);
    expect(editedCard.success).toBe(true);

    // Switch back to ACTIVE and clear note
    const backActive = await updateProject(maintProjectId, { status: "ACTIVE", statusNote: "" }, adminId);
    expect(backActive.success).toBe(true);
    expect(backActive.data?.status).toBe("ACTIVE");
    expect(backActive.data?.statusNote).toBeNull();
  });

  it("keeps status and isArchived synchronized across archive, unarchive, and conflicting MCP inputs", async () => {
    await expect(
      executeMcpTool("update_project", { id: maintProjectId, status: "ACTIVE", isArchived: true }, { userId: ownerId })
    ).rejects.toThrow(/Conflicting status and isArchived/);

    const archivedViaStatus = await updateProject(maintProjectId, { status: "ARCHIVED" }, ownerId);
    expect(archivedViaStatus.success).toBe(true);
    expect(archivedViaStatus.data?.status).toBe("ARCHIVED");
    expect(archivedViaStatus.data?.isArchived).toBe(true);

    const restored = await unarchiveProject(maintProjectId, ownerId);
    expect(restored.success).toBe(true);
    expect(restored.data?.status).toBe("ACTIVE");
    expect(restored.data?.isArchived).toBe(false);
  });

  it("filters projects by status in service, REST API, and MCP tools", async () => {
    await updateProject(
      maintProjectId,
      { status: "MAINTENANCE", statusNote: "Security fixes only" },
      ownerId
    );

    // Service filtering
    const activeOnly = await getProjects(ownerId, { status: "ACTIVE" });
    expect(activeOnly.data?.map((p) => p.id)).toEqual([activeProjectId]);

    const maintOnly = await getProjects(ownerId, { status: "MAINTENANCE" });
    expect(maintOnly.data?.map((p) => p.id)).toEqual([maintProjectId]);

    const archivedOnly = await getProjects(ownerId, { status: "ARCHIVED" });
    expect(archivedOnly.data?.map((p) => p.id)).toEqual([archivedProjectId]);

    const allStatuses = await getProjects(ownerId, { status: "ALL" });
    expect(allStatuses.data).toHaveLength(3);

    // Default (isArchived=false) includes both ACTIVE and MAINTENANCE
    const defaultNonArchived = await getProjects(ownerId, false);
    expect(defaultNonArchived.data?.map((p) => p.id).sort()).toEqual([activeProjectId, maintProjectId].sort());

    // REST GET /api/v1/projects?status=MAINTENANCE
    const restRes = await getProjectsRoute(
      new NextRequest("http://localhost:3000/api/v1/projects?status=MAINTENANCE", {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    );
    expect(restRes.status).toBe(200);
    const restJson = await restRes.json();
    expect(restJson.data).toHaveLength(1);
    expect(restJson.data[0].id).toBe(maintProjectId);
    expect(restJson.data[0].status).toBe("MAINTENANCE");
    expect(restJson.data[0].statusNote).toBe("Security fixes only");

    // REST invalid status -> 400
    const badRest = await getProjectsRoute(
      new NextRequest("http://localhost:3000/api/v1/projects?status=BOGUS", {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    );
    expect(badRest.status).toBe(400);

    // REST PUT /api/v1/projects/[id]
    const putRes = await updateProjectRoute(
      new NextRequest(`http://localhost:3000/api/v1/projects/${activeProjectId}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: "MAINTENANCE", statusNote: "Paused for Q1" }),
      }),
      { params: Promise.resolve({ id: activeProjectId }) }
    );
    expect(putRes.status).toBe(200);
    const putJson = await putRes.json();
    expect(putJson.data.status).toBe("MAINTENANCE");
    expect(putJson.data.statusNote).toBe("Paused for Q1");

    // MCP list_projects, get_project, and update_project
    const mcpMaint = await executeMcpTool("list_projects", { status: "MAINTENANCE", compact: true }, { userId: ownerId });
    expect(mcpMaint.projects).toHaveLength(2);
    expect(mcpMaint.projects.every((p: { status: string }) => p.status === "MAINTENANCE")).toBe(true);

    const mcpProject = await executeMcpTool("get_project", { id: activeProjectId }, { userId: ownerId });
    expect(mcpProject.project.status).toBe("MAINTENANCE");
    expect(mcpProject.project.statusNote).toBe("Paused for Q1");

    const mcpUpdate = await executeMcpTool(
      "update_project",
      { id: activeProjectId, status: "ACTIVE", statusNote: "" },
      { userId: ownerId }
    );
    expect(mcpUpdate.project.status).toBe("ACTIVE");
    expect(mcpUpdate.project.statusNote).toBeNull();
  });
});

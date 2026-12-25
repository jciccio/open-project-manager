import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createTestUser, cleanupTestUser } from "@/test/helpers";
import {
  archiveProject,
  createProject,
  getProjects,
  reorderProjects,
  unarchiveProject,
} from "@/lib/services/projects";
import { executeMcpTool } from "@/mcp/core";
import { GET as getProjectsRoute } from "@/app/api/v1/projects/route";
import { POST as reorderProjectsRoute } from "@/app/api/v1/projects/reorder/route";

vi.mock("@/lib/webhooks", () => ({ triggerWebhooks: vi.fn() }));

describe("Manual project ranking (#368)", () => {
  let ownerId: string;
  let ownerToken: string;
  let memberId: string;
  let outsiderId: string;
  let p1Id: string;
  let p2Id: string;
  let p3Id: string;

  beforeEach(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const owner = await createTestUser(`rank-owner-${suffix}`);
    ownerId = owner.user.id;
    ownerToken = owner.token;
    memberId = (await createTestUser(`rank-member-${suffix}`)).user.id;
    outsiderId = (await createTestUser(`rank-outsider-${suffix}`)).user.id;

    // Explicit staggered createdAt timestamps so unranked fallback order is deterministic
    p1Id = (await createProject({ name: "Alpha", key: "ALP" }, ownerId)).data!.id;
    p2Id = (await createProject({ name: "Beta", key: "BET" }, ownerId)).data!.id;
    p3Id = (await createProject({ name: "Gamma", key: "GAM" }, ownerId)).data!.id;

    await db.project.update({ where: { id: p1Id }, data: { createdAt: new Date("2026-01-01T00:00:00Z") } });
    await db.project.update({ where: { id: p2Id }, data: { createdAt: new Date("2026-02-01T00:00:00Z") } });
    await db.project.update({ where: { id: p3Id }, data: { createdAt: new Date("2026-03-01T00:00:00Z") } });

    await db.projectMember.create({ data: { projectId: p1Id, userId: memberId, role: "MEMBER" } });
  });

  afterEach(async () => {
    await cleanupTestUser(ownerId);
    await cleanupTestUser(memberId);
    await cleanupTestUser(outsiderId);
  });

  it("defaults existing projects to unranked (null) and orders ranked projects first when sorting by rank", async () => {
    const initial = await getProjects(ownerId, { sort: "rank" });
    expect(initial.success).toBe(true);
    expect(initial.data?.every((p) => p.rank === null)).toBe(true);
    // All unranked -> newest first
    expect(initial.data?.map((p) => p.id)).toEqual([p3Id, p2Id, p1Id]);

    const reorderRes = await reorderProjects(
      [
        { id: p1Id, rank: 1 },
        { id: p2Id, rank: 2 },
      ],
      ownerId
    );
    expect(reorderRes.success).toBe(true);

    const byRank = await getProjects(ownerId, { sort: "rank" });
    // Ranked (p1=1, p2=2) come before unranked (p3=null)
    expect(byRank.data?.map((p) => [p.id, p.rank])).toEqual([
      [p1Id, 1],
      [p2Id, 2],
      [p3Id, null],
    ]);

    // Archiving and restoring preserves rank
    await archiveProject(p1Id, ownerId);
    const restored = await unarchiveProject(p1Id, ownerId);
    expect(restored.data?.rank).toBe(1);
  });

  it("supports REST API GET ?sort=rank and POST /api/v1/projects/reorder", async () => {
    const postRes = await reorderProjectsRoute(
      new NextRequest("http://localhost:3000/api/v1/projects/reorder", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          items: [
            { id: p2Id, rank: 1 },
            { id: p3Id, rank: 2 },
          ],
        }),
      })
    );
    expect(postRes.status).toBe(200);
    const postJson = await postRes.json();
    expect(postJson).toEqual({ success: true, count: 2 });

    const getRes = await getProjectsRoute(
      new NextRequest("http://localhost:3000/api/v1/projects?sort=rank", {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    );
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.data.map((p: { id: string; rank: number | null }) => [p.id, p.rank])).toEqual([
      [p2Id, 1],
      [p3Id, 2],
      [p1Id, null],
    ]);

    // Invalid sort -> 400
    const badSort = await getProjectsRoute(
      new NextRequest("http://localhost:3000/api/v1/projects?sort=invalid", {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    );
    expect(badSort.status).toBe(400);
  });

  it("supports MCP list_projects(sort: 'rank'), get_project, update_project(rank), and reorder_projects with permission enforcement", async () => {
    const reordered = await executeMcpTool(
      "reorder_projects",
      {
        items: [
          { id: p3Id, rank: 1 },
          { id: p1Id, rank: 2 },
        ],
      },
      { userId: ownerId }
    );
    expect(reordered).toEqual({ success: true, count: 2 });

    const listed = await executeMcpTool(
      "list_projects",
      { sort: "rank", compact: true },
      { userId: ownerId }
    );
    expect(listed.projects.map((p: { id: string; rank: number | null }) => [p.id, p.rank])).toEqual([
      [p3Id, 1],
      [p1Id, 2],
      [p2Id, null],
    ]);

    const overview = await executeMcpTool("get_project", { id: p3Id }, { userId: ownerId });
    expect(overview.project.rank).toBe(1);

    // Clear rank via update_project
    const cleared = await executeMcpTool("update_project", { id: p3Id, rank: null }, { userId: ownerId });
    expect(cleared.project.rank).toBeNull();

    // MEMBER gets Insufficient permission (consistent with #359)
    await expect(
      executeMcpTool("reorder_projects", { items: [{ id: p1Id, rank: 1 }] }, { userId: memberId })
    ).rejects.toThrow("Insufficient permission: reordering projects requires ADMIN on this project.");

    // Private outsider gets not found (no existence leak)
    await expect(
      executeMcpTool("reorder_projects", { items: [{ id: p1Id, rank: 1 }] }, { userId: outsiderId })
    ).rejects.toThrow("One or more projects were not found.");

    // Duplicate IDs rejected
    await expect(
      executeMcpTool(
        "reorder_projects",
        {
          items: [
            { id: p1Id, rank: 1 },
            { id: p1Id, rank: 2 },
          ],
        },
        { userId: ownerId }
      )
    ).rejects.toThrow(/Duplicate project IDs/);
  });
});

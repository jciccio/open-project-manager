import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { executeMcpTool } from "../core";
import { db } from "@/lib/db";
import { createTestUser, cleanupTestUser } from "@/test/helpers";
import { createCard } from "@/lib/services/cards";
import { uploadAttachment } from "@/lib/services/attachments";

vi.mock("@/lib/webhooks", () => ({ triggerWebhooks: vi.fn() }));

describe("MCP write tool permission errors (#359)", () => {
  let ownerId: string;
  let memberUserId: string;
  let outsiderId: string;
  let projectId: string;
  let columnId: string;
  let otherColumnId: string;
  let cardId: string;
  let otherCardId: string;
  let commentId: string;
  let relationId: string;
  let projectLabelId: string;
  let cardTypeId: string;
  let attachmentId: string;
  let linkId: string;
  let savedViewId: string;
  let targetProjectId: string;

  beforeEach(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    ownerId = (await createTestUser(`mcp-perm-owner-${suffix}`)).user.id;
    memberUserId = (await createTestUser(`mcp-perm-member-${suffix}`)).user.id;
    outsiderId = (await createTestUser(`mcp-perm-outsider-${suffix}`)).user.id;

    const projRes = await executeMcpTool("create_project", { name: "Perm Project" }, { userId: ownerId });
    projectId = projRes.project!.id;
    const cols = (projRes.project as unknown as { columns: { id: string }[] }).columns;
    columnId = cols[0].id;
    otherColumnId = cols[1].id;

    const targetProjRes = await executeMcpTool("create_project", { name: "Target Perm Project" }, { userId: ownerId });
    targetProjectId = targetProjRes.project!.id;

    const card1 = await createCard({ projectId, columnId, title: "Card One" }, ownerId);
    cardId = card1.data!.id;
    const card2 = await createCard({ projectId, columnId, title: "Card Two" }, ownerId);
    otherCardId = card2.data!.id;

    const commentRes = await executeMcpTool(
      "add_comment",
      { cardId, content: "Initial comment" },
      { userId: ownerId }
    );
    commentId = commentRes.comment!.id;

    const relRes = await executeMcpTool(
      "add_card_relation",
      { sourceCardId: cardId, targetCardId: otherCardId },
      { userId: ownerId }
    );
    relationId = relRes.relation!.id;

    const labelRes = await executeMcpTool("create_label", { name: "Bug", projectId }, { userId: ownerId });
    projectLabelId = labelRes.label!.id;

    const typeRes = await executeMcpTool("create_card_type", { projectId, name: "Story" }, { userId: ownerId });
    cardTypeId = typeRes.cardType!.id;

    const attachRes = await uploadAttachment(
      { cardId, filename: "notes.txt", contentBuffer: Buffer.from("hello"), mimeType: "text/plain" },
      ownerId
    );
    attachmentId = attachRes.data!.id;

    const linkRes = await executeMcpTool(
      "add_card_link",
      { cardId, url: "https://example.com/spec" },
      { userId: ownerId }
    );
    linkId = linkRes.link!.id;

    const viewRes = await executeMcpTool(
      "create_saved_view",
      { projectId, name: "Default View", filterJson: "{}" },
      { userId: ownerId }
    );
    savedViewId = viewRes.savedView!.id;
  });

  afterEach(async () => {
    await cleanupTestUser(ownerId);
    await cleanupTestUser(memberUserId);
    await cleanupTestUser(outsiderId);
  });

  it("reports Insufficient permission (not 'not found') when a VIEWER invokes write tools", async () => {
    await db.projectMember.create({ data: { projectId, userId: memberUserId, role: "VIEWER" } });
    await db.projectMember.create({ data: { projectId: targetProjectId, userId: memberUserId, role: "MEMBER" } });
    const asViewer = { userId: memberUserId };

    const memberCases: Array<[string, Record<string, unknown>]> = [
      ["create_card", { projectId, columnId, title: "Nope" }],
      ["update_card", { id: cardId, title: "Nope" }],
      ["move_card", { id: cardId, targetColumnId: otherColumnId }],
      ["move_card_to_project", { id: cardId, targetProjectId }],
      ["reorder_cards", { items: [{ id: cardId, order: 1 }] }],
      ["delete_card", { id: cardId }],
      ["archive_card", { id: cardId }],
      ["unarchive_card", { id: cardId }],
      ["add_comment", { cardId, content: "Nope" }],
      ["update_comment", { commentId, content: "Nope" }],
      ["add_card_relation", { sourceCardId: cardId, targetCardId: otherCardId }],
      ["remove_card_relation", { relationId }],
      ["create_label", { name: "ViewerLabel", projectId }],
      ["add_attachment", { cardId, filename: "a.txt", contentBase64: Buffer.from("a").toString("base64") }],
      ["delete_attachment", { id: attachmentId }],
      ["add_card_link", { cardId, url: "https://example.com" }],
      ["remove_card_link", { linkId }],
      ["create_saved_view", { projectId, name: "Viewer View" }],
      ["update_saved_view", { id: savedViewId, name: "Viewer View" }],
      ["delete_saved_view", { id: savedViewId }],
    ];

    for (const [tool, args] of memberCases) {
      await expect(executeMcpTool(tool, args, asViewer), tool).rejects.toThrow(
        /Insufficient permission: .* requires MEMBER on this project\./
      );
    }

    const adminCases: Array<[string, Record<string, unknown>]> = [
      ["update_project", { id: projectId, name: "Viewer Edit" }],
      ["create_column", { projectId, name: "Viewer Col" }],
      ["update_column", { id: columnId, name: "Viewer Col" }],
      ["delete_column", { id: columnId }],
      ["update_label", { id: projectLabelId, color: "#ff0000" }],
      ["create_card_type", { projectId, name: "Viewer Type" }],
      ["update_card_type", { id: cardTypeId, name: "Viewer Type" }],
      ["delete_card_type", { id: cardTypeId }],
    ];

    for (const [tool, args] of adminCases) {
      await expect(executeMcpTool(tool, args, asViewer), tool).rejects.toThrow(
        /Insufficient permission: .* requires ADMIN on this project\./
      );
    }

    await expect(executeMcpTool("delete_project", { id: projectId }, asViewer)).rejects.toThrow(
      "Insufficient permission: deleting a project requires OWNER on this project."
    );
  });

  it("reports Insufficient permission when a MEMBER invokes ADMIN/OWNER tools and when ADMIN invokes delete_project", async () => {
    const membership = await db.projectMember.create({ data: { projectId, userId: memberUserId, role: "MEMBER" } });
    const asMember = { userId: memberUserId };

    for (const [tool, args] of [
      ["update_project", { id: projectId, name: "Member Edit" }],
      ["create_column", { projectId, name: "Member Col" }],
      ["update_column", { id: columnId, name: "Member Col" }],
      ["delete_column", { id: columnId }],
      ["update_label", { id: projectLabelId, color: "#ff0000" }],
      ["create_card_type", { projectId, name: "Member Type" }],
      ["update_card_type", { id: cardTypeId, name: "Member Type" }],
      ["delete_card_type", { id: cardTypeId }],
    ] as Array<[string, Record<string, unknown>]>) {
      await expect(executeMcpTool(tool, args, asMember), tool).rejects.toThrow(
        /Insufficient permission: .* requires ADMIN on this project\./
      );
    }

    await expect(executeMcpTool("delete_project", { id: projectId }, asMember)).rejects.toThrow(
      "Insufficient permission: deleting a project requires OWNER on this project."
    );

    await db.projectMember.update({ where: { id: membership.id }, data: { role: "ADMIN" } });
    await expect(executeMcpTool("delete_project", { id: projectId }, asMember)).rejects.toThrow(
      "Insufficient permission: deleting a project requires OWNER on this project."
    );
  });

  it("reports Insufficient permission for a non-member on an INTERNAL project (implicit VIEWER)", async () => {
    await db.project.update({ where: { id: projectId }, data: { visibility: "INTERNAL" } });
    const asInternalViewer = { userId: outsiderId };

    await expect(executeMcpTool("delete_column", { id: columnId }, asInternalViewer)).rejects.toThrow(
      "Insufficient permission: deleting a column requires ADMIN on this project."
    );
    await expect(
      executeMcpTool("create_card", { projectId, columnId, title: "Internal Viewer" }, asInternalViewer)
    ).rejects.toThrow("Insufficient permission: creating a card requires MEMBER on this project.");
    await expect(executeMcpTool("add_comment", { cardId, content: "Hi" }, asInternalViewer)).rejects.toThrow(
      "Insufficient permission: adding a comment requires MEMBER on this project."
    );
  });

  it("still reports 'not found' to an outsider without access to a private project", async () => {
    const asOutsider = { userId: outsiderId };

    await expect(executeMcpTool("delete_column", { id: columnId }, asOutsider)).rejects.toThrow(
      `Column with ID ${columnId} not found.`
    );
    await expect(executeMcpTool("update_project", { id: projectId, name: "X" }, asOutsider)).rejects.toThrow(
      `Project with ID ${projectId} not found.`
    );
    await expect(executeMcpTool("delete_project", { id: projectId }, asOutsider)).rejects.toThrow(
      `Project with ID ${projectId} not found.`
    );
    await expect(executeMcpTool("delete_card", { id: cardId }, asOutsider)).rejects.toThrow(
      `Card with ID ${cardId} not found.`
    );
    await expect(executeMcpTool("add_comment", { cardId, content: "X" }, asOutsider)).rejects.toThrow(
      `Card with ID ${cardId} not found.`
    );
    await expect(executeMcpTool("delete_attachment", { id: attachmentId }, asOutsider)).rejects.toThrow(
      `Attachment with ID ${attachmentId} not found.`
    );

    // Source MEMBER moving card to an inaccessible private target project must not leak target existence
    await db.projectMember.create({ data: { projectId, userId: memberUserId, role: "MEMBER" } });
    await expect(
      executeMcpTool("move_card_to_project", { id: cardId, targetProjectId }, { userId: memberUserId })
    ).rejects.toThrow(`Project with ID ${targetProjectId} not found.`);

    // Source MEMBER moving card to a target project where they are only VIEWER gets Insufficient permission
    await db.projectMember.create({ data: { projectId: targetProjectId, userId: memberUserId, role: "VIEWER" } });
    await expect(
      executeMcpTool("move_card_to_project", { id: cardId, targetProjectId }, { userId: memberUserId })
    ).rejects.toThrow("Insufficient permission: moving a card to another project requires MEMBER on this project.");
  });
});

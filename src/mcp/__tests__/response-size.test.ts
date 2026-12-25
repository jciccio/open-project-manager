import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { executeMcpTool } from "../core";
import { createTestUser, cleanupTestUser } from "@/test/helpers";

vi.mock("@/lib/webhooks", () => ({ triggerWebhooks: vi.fn() }));

describe("MCP response size reduction (#366)", () => {
  let userId: string;
  let projectId: string;
  let projectKey: string;
  let secondProjectId: string;
  let todoColId: string;
  let doneColId: string;
  let cardId: string;
  let cardIdentifier: string;
  let labelId: string;

  const longDescription = "Detailed specification paragraph. ".repeat(150);
  const longComment = "Long discussion comment body. ".repeat(120);

  beforeEach(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    userId = (await createTestUser(`mcp-size-${suffix}`)).user.id;

    const projRes = await executeMcpTool(
      "create_project",
      { name: "Alpha Project", key: "ALP", description: longDescription },
      { userId }
    );
    projectId = projRes.project.id;
    projectKey = projRes.project.key;
    todoColId = projRes.project.columns[0].id;
    doneColId = projRes.project.columns[3].id;

    const secondProj = await executeMcpTool(
      "create_project",
      { name: "Beta Project", key: "BET", description: longDescription },
      { userId }
    );
    secondProjectId = secondProj.project.id;

    const labelRes = await executeMcpTool("create_label", { name: "backend", projectId }, { userId });
    labelId = labelRes.label.id;

    const cardRes = await executeMcpTool(
      "create_card",
      {
        projectId,
        columnId: todoColId,
        title: "Heavy Card",
        description: longDescription,
        priority: "HIGH",
        points: 5,
        labelIds: [labelId],
      },
      { userId }
    );
    cardId = cardRes.card.id;
    cardIdentifier = `${projectKey}-${cardRes.card.number}`;

    await executeMcpTool("add_comment", { cardId, content: longComment }, { userId });
    await executeMcpTool("add_comment", { cardId, content: `${longComment} #2` }, { userId });
  });

  afterEach(async () => {
    await cleanupTestUser(userId);
  });

  describe("list_projects", () => {
    it("omits descriptions with includeDescription: false and shrinks payload drastically", async () => {
      const full = await executeMcpTool("list_projects", {}, { userId });
      const noDesc = await executeMcpTool("list_projects", { includeDescription: false }, { userId });
      const compact = await executeMcpTool("list_projects", { compact: true }, { userId });

      expect(full.projects).toHaveLength(2);
      expect(full.projects[0].description).toBe(longDescription);

      expect(noDesc.projects).toHaveLength(2);
      for (const p of noDesc.projects) {
        expect(p).not.toHaveProperty("description");
        expect(p).toHaveProperty("id");
        expect(p).toHaveProperty("key");
        expect(p).toHaveProperty("name");
      }

      expect(compact.projects).toHaveLength(2);
      for (const p of compact.projects) {
        expect(Object.keys(p).sort()).toEqual(["_count", "id", "isArchived", "key", "name", "rank", "status"]);
      }

      expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(full).length / 10);
    });

    it("supports case-insensitive lookup by key", async () => {
      const lookup = await executeMcpTool("list_projects", { key: "alp", compact: true }, { userId });
      expect(lookup.projects).toHaveLength(1);
      expect(lookup.projects[0].id).toBe(projectId);
      expect(lookup.projects[0].key).toBe("ALP");
    });
  });

  describe("list_cards", () => {
    it("supports compact: true, includeDescription: false, and fields projection while keeping cursor pagination intact", async () => {
      // Create a second card so we can test cursor pagination with fields omitting id & order
      await executeMcpTool(
        "create_card",
        { projectId, columnId: todoColId, title: "Second Card", description: longDescription, priority: "LOW" },
        { userId }
      );

      const full = await executeMcpTool("list_cards", { projectId }, { userId });
      const compact = await executeMcpTool("list_cards", { projectId, compact: true }, { userId });
      const noDesc = await executeMcpTool("list_cards", { projectId, includeDescription: false }, { userId });
      const projectedPage1 = await executeMcpTool(
        "list_cards",
        { projectId, fields: ["identifier", "title", "columnId", "priority"], limit: 1 },
        { userId }
      );

      expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(full).length / 4);
      expect(compact.cards[0]).not.toHaveProperty("description");
      expect(compact.cards[0]).not.toHaveProperty("labels");
      expect(compact.cards[0].identifier).toBe(cardIdentifier);

      expect(noDesc.cards[0]).not.toHaveProperty("description");
      expect(noDesc.cards[0].labels).toHaveLength(1);

      expect(projectedPage1.cards).toHaveLength(1);
      expect(Object.keys(projectedPage1.cards[0]).sort()).toEqual(["columnId", "identifier", "priority", "title"]);
      expect(projectedPage1.cards[0].identifier).toBe(cardIdentifier);
      expect(projectedPage1.nextCursor).toBeTruthy();

      const projectedPage2 = await executeMcpTool(
        "list_cards",
        {
          projectId,
          fields: ["identifier", "title", "columnId", "priority"],
          limit: 1,
          cursor: projectedPage1.nextCursor,
        },
        { userId }
      );
      expect(projectedPage2.cards).toHaveLength(1);
      expect(projectedPage2.cards[0].title).toBe("Second Card");
      expect(projectedPage2.nextCursor).toBeNull();
    });

    it("supports fields projection with priority ordering and rejects unknown fields", async () => {
      const byPriority = await executeMcpTool(
        "list_cards",
        { projectId, orderBy: "priority", fields: ["title", "priority"] },
        { userId }
      );
      expect(byPriority.cards).toEqual([{ title: "Heavy Card", priority: "HIGH" }]);

      await expect(
        executeMcpTool("list_cards", { projectId, fields: ["title", "nonexistent"] }, { userId })
      ).rejects.toThrow(/Invalid fields: nonexistent/);
    });
  });

  describe("get_card and get_card_by_identifier", () => {
    it("supports includeComments: false, compact: true, and fields projection", async () => {
      const full = await executeMcpTool("get_card_by_identifier", { identifier: cardIdentifier }, { userId });
      const noComments = await executeMcpTool(
        "get_card_by_identifier",
        { identifier: cardIdentifier, includeComments: false },
        { userId }
      );
      const compact = await executeMcpTool(
        "get_card_by_identifier",
        { identifier: cardIdentifier, compact: true },
        { userId }
      );
      const projected = await executeMcpTool(
        "get_card",
        { id: cardId, fields: ["identifier", "title", "columnId", "priority"] },
        { userId }
      );

      expect(full.card.comments).toHaveLength(2);
      expect(noComments.card).not.toHaveProperty("comments");
      expect(noComments.card._count).toEqual({ comments: 2 });

      expect(compact.card).not.toHaveProperty("comments");
      expect(compact.card).not.toHaveProperty("description");
      expect(compact.card).not.toHaveProperty("labels");
      expect(compact.card.identifier).toBe(cardIdentifier);
      expect(compact.card._count).toEqual({ comments: 2 });
      expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(full).length / 10);

      expect(projected.card).toEqual({
        identifier: cardIdentifier,
        title: "Heavy Card",
        columnId: todoColId,
        priority: "HIGH",
      });
    });

    it("rejects empty or invalid fields arrays", async () => {
      await expect(
        executeMcpTool("get_card", { id: cardId, fields: [] }, { userId })
      ).rejects.toThrow(/non-empty array/);
      await expect(
        executeMcpTool("get_card_by_identifier", { identifier: cardIdentifier, fields: ["bogus"] }, { userId })
      ).rejects.toThrow(/Invalid fields: bogus/);
    });
  });

  describe("compact write tools", () => {
    it("returns compact payloads for create_card, update_card, move_card, archive_card, unarchive_card, move_card_to_project, add_comment, and update_comment", async () => {
      const created = await executeMcpTool(
        "create_card",
        {
          projectId,
          columnId: todoColId,
          title: "Compact Created",
          description: longDescription,
          labelIds: [labelId],
          compact: true,
        },
        { userId }
      );
      expect(Object.keys(created.card).sort()).toEqual([
        "columnId",
        "id",
        "identifier",
        "number",
        "projectId",
        "title",
        "updatedAt",
      ]);
      expect(created.card.identifier).toBe(`${projectKey}-${created.card.number}`);
      expect(created.card).not.toHaveProperty("description");
      expect(created.card).not.toHaveProperty("labels");

      const updated = await executeMcpTool(
        "update_card",
        { id: created.card.id, title: "Compact Updated", description: longDescription, compact: true },
        { userId }
      );
      expect(Object.keys(updated.card).sort()).toEqual([
        "columnId",
        "id",
        "identifier",
        "number",
        "projectId",
        "title",
        "updatedAt",
      ]);
      expect(updated.card.title).toBe("Compact Updated");

      const moved = await executeMcpTool(
        "move_card",
        { id: created.card.id, targetColumnId: doneColId, compact: true },
        { userId }
      );
      expect(moved.card.columnId).toBe(doneColId);
      expect(moved.card.identifier).toBe(created.card.identifier);
      expect(moved.card).not.toHaveProperty("description");

      const archived = await executeMcpTool("archive_card", { id: created.card.id, compact: true }, { userId });
      expect(archived.card.identifier).toBe(created.card.identifier);
      expect(archived.card).not.toHaveProperty("description");

      const unarchived = await executeMcpTool("unarchive_card", { id: created.card.id, compact: true }, { userId });
      expect(unarchived.card.identifier).toBe(created.card.identifier);

      const commentRes = await executeMcpTool(
        "add_comment",
        { cardId: created.card.id, content: longComment, compact: true },
        { userId }
      );
      expect(Object.keys(commentRes.comment).sort()).toEqual(["cardId", "createdAt", "id"]);
      expect(commentRes.comment).not.toHaveProperty("content");

      const updatedComment = await executeMcpTool(
        "update_comment",
        { commentId: commentRes.comment.id, content: `${longComment} edited`, compact: true },
        { userId }
      );
      expect(Object.keys(updatedComment.comment).sort()).toEqual(["cardId", "createdAt", "id"]);

      const transferred = await executeMcpTool(
        "move_card_to_project",
        { id: created.card.id, targetProjectId: secondProjectId, compact: true },
        { userId }
      );
      expect(Object.keys(transferred.card).sort()).toEqual([
        "columnId",
        "id",
        "identifier",
        "number",
        "projectId",
        "title",
        "updatedAt",
      ]);
      expect(transferred.card.identifier).toMatch(/^BET-\d+$/);
      expect(transferred.moved).toHaveLength(1);
    });
  });
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import crypto from "crypto";
import { db } from "@/lib/db";
import { createTestUser, createTestProject, createTestColumn, createTestCard, cleanupTestUser } from "@/test/helpers";
import { createWebhook } from "@/lib/services/webhooks";
import { triggerWebhooks } from "@/lib/webhooks";
import { isDiscordWebhookUrl, formatDiscordEventWebhookPayload } from "../discordWebhook";

describe("Discord Webhook Notifications", () => {
  describe("isDiscordWebhookUrl", () => {
    it("accepts valid Discord webhook URLs across supported hosts and API versions", () => {
      expect(isDiscordWebhookUrl("https://discord.com/api/webhooks/123456789/abc_def-123")).toBe(true);
      expect(isDiscordWebhookUrl("https://discordapp.com/api/webhooks/123456789/abc")).toBe(true);
      expect(isDiscordWebhookUrl("https://ptb.discord.com/api/v10/webhooks/123456789/token-1/")).toBe(true);
      expect(isDiscordWebhookUrl("https://canary.discord.com/api/webhooks/999/secret")).toBe(true);
    });

    it("rejects non-HTTPS, /slack suffix, credentials, and spoofed/unrelated hosts", () => {
      expect(isDiscordWebhookUrl("http://discord.com/api/webhooks/123/abc")).toBe(false);
      expect(isDiscordWebhookUrl("https://discord.com/api/webhooks/123/abc/slack")).toBe(false);
      expect(isDiscordWebhookUrl("https://user:pass@discord.com/api/webhooks/123/abc")).toBe(false);
      expect(isDiscordWebhookUrl("https://discord.com.evil.com/api/webhooks/123/abc")).toBe(false);
      expect(isDiscordWebhookUrl("https://example.com/webhooks/123/abc")).toBe(false);
      expect(isDiscordWebhookUrl("not a url")).toBe(false);
    });
  });

  describe("formatDiscordEventWebhookPayload", () => {
    const baseCtx = {
      timestamp: "2026-12-01T12:00:00.000Z",
      project: { id: "proj-1", name: "Core Platform", key: "CORE" },
      card: {
        id: "card-1",
        number: 42,
        title: "Ship Discord notifications",
        priority: "HIGH",
        points: 3,
        column: { name: "In Progress" },
      },
      actor: { name: "Alice", email: "alice@example.com" },
    };

    it("formats card_created, moved, project_changed, priority_changed, comment_added, archived, and project_created", () => {
      const created = formatDiscordEventWebhookPayload({ ...baseCtx, event: "card_created", toValue: "Ship Discord notifications" });
      expect(created.allowed_mentions).toEqual({ parse: [] });
      expect(created.embeds[0].title).toBe("Card created — CORE-42: Ship Discord notifications");
      expect(created.embeds[0].color).toBe(0x22c55e);
      expect(created.embeds[0].url).toBe("http://localhost:3000/projects/proj-1?card=CORE-42");
      expect(created.embeds[0].fields?.find((f) => f.name === "By")?.value).toBe("Alice");

      const moved = formatDiscordEventWebhookPayload({ ...baseCtx, event: "moved", fromValue: "To Do", toValue: "Done" });
      expect(moved.embeds[0].color).toBe(0x3b82f6);
      expect(moved.embeds[0].description).toBe("Moved from **To Do** to **Done**");

      const transferred = formatDiscordEventWebhookPayload({ ...baseCtx, event: "project_changed", fromValue: "OLD-9", toValue: "CORE-42" });
      expect(transferred.embeds[0].description).toBe("Moved from **OLD-9** to **CORE-42**");

      const priority = formatDiscordEventWebhookPayload({ ...baseCtx, event: "priority_changed", fromValue: "LOW", toValue: "URGENT" });
      expect(priority.embeds[0].color).toBe(0xf59e0b);
      expect(priority.embeds[0].description).toContain("LOW");

      const comment = formatDiscordEventWebhookPayload({ ...baseCtx, event: "comment_added", toValue: "Looks good @everyone!" });
      expect(comment.embeds[0].title).toContain("New comment — CORE-42");
      expect(comment.embeds[0].description).toBe("Looks good @everyone!");
      expect(comment.allowed_mentions).toEqual({ parse: [] });

      const archived = formatDiscordEventWebhookPayload({ ...baseCtx, event: "archived" });
      expect(archived.embeds[0].title).toContain("Card archived — CORE-42");

      const projCreated = formatDiscordEventWebhookPayload({
        event: "project_created",
        timestamp: baseCtx.timestamp,
        project: baseCtx.project,
        actor: baseCtx.actor,
        toValue: "Core Platform",
      });
      expect(projCreated.embeds[0].url).toBe("http://localhost:3000/projects/proj-1");
      expect(projCreated.embeds[0].title).toBe("Project created: Core Platform (CORE)");
    });

    it("handles unknown events and truncates oversized titles/descriptions", () => {
      const res = formatDiscordEventWebhookPayload({
        ...baseCtx,
        event: "custom_audit_event",
        card: { ...baseCtx.card, title: "X".repeat(300) },
        toValue: "Y".repeat(1500),
      });
      expect(res.embeds[0].title!.length).toBeLessThanOrEqual(256);
      expect(res.embeds[0].description!.length).toBeLessThanOrEqual(1000);
    });
  });

  describe("triggerWebhooks Discord integration", () => {
    let userId: string;
    let projectId: string;
    let otherProjectId: string;
    let columnId: string;
    let cardId: string;
    let foreignCardId: string;
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
      const userRes = await createTestUser(`discord-wh-user-${Date.now()}`);
      userId = userRes.user.id;

      const project = await createTestProject(userId, "Discord WH Project", "DWH");
      projectId = project.id;
      const col = await createTestColumn(projectId, "To Do");
      columnId = col.id;
      const card = await createTestCard(projectId, columnId, "Notify Discord Channel");
      cardId = card.id;

      const otherProject = await createTestProject(userId, "Foreign WH Project", "FWH");
      otherProjectId = otherProject.id;
      const otherCol = await createTestColumn(otherProjectId, "Backlog");
      foreignCardId = (await createTestCard(otherProjectId, otherCol.id, "Secret Foreign Card")).id;

      fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(async () => {
      vi.unstubAllGlobals();
      await cleanupTestUser(userId);
    });

    it("delivers Discord embeds to Discord webhook URLs and standard JSON to generic webhooks on the same project", async () => {
      const discordUrl = "https://discord.com/api/webhooks/111222333/secret-discord-token";
      const genericUrl = "https://example.com/opm-hook";

      const discordHook = await createWebhook(projectId, { url: discordUrl, events: ["card_created"] }, userId);
      await createWebhook(projectId, { url: genericUrl, events: ["card_created"] }, userId);

      await triggerWebhooks(projectId, "card_created", {
        cardId,
        actorUserId: userId,
        toValue: "Notify Discord Channel",
      });
      await new Promise((resolve) => setImmediate(resolve));

      expect(fetchMock).toHaveBeenCalledTimes(2);

      const discordCall = fetchMock.mock.calls.find(([url]) => url === discordUrl)!;
      const genericCall = fetchMock.mock.calls.find(([url]) => url === genericUrl)!;

      const discordBodyStr = String(discordCall[1].body);
      const discordParsed = JSON.parse(discordBodyStr);
      expect(discordParsed.allowed_mentions).toEqual({ parse: [] });
      expect(discordParsed.embeds).toHaveLength(1);
      expect(discordParsed.embeds[0].title).toContain("DWH-1: Notify Discord Channel");
      expect(discordParsed.embeds[0].url).toBe(`http://localhost:3000/projects/${projectId}?card=DWH-1`);

      const expectedSig = crypto.createHmac("sha256", discordHook.data!.secret).update(discordBodyStr).digest("hex");
      expect(discordCall[1].headers["X-OPM-Signature"]).toBe(`sha256=${expectedSig}`);

      const genericParsed = JSON.parse(String(genericCall[1].body));
      expect(genericParsed.event).toBe("card_created");
      expect(genericParsed.cardId).toBe(cardId);
      expect(genericParsed.embeds).toBeUndefined();
    });

    it("does not enrich Discord embeds with a card from another project", async () => {
      const discordUrl = "https://discord.com/api/webhooks/444555666/secret-token";
      await createWebhook(projectId, { url: discordUrl, events: ["moved"] }, userId);

      await triggerWebhooks(projectId, "moved", {
        cardId: foreignCardId,
        actorUserId: userId,
        fromValue: "A",
        toValue: "B",
      });
      await new Promise((resolve) => setImmediate(resolve));

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const payload = JSON.parse(String(fetchMock.mock.calls[0][1].body));
      expect(payload.embeds[0].title).not.toContain("Secret Foreign Card");
      expect(payload.embeds[0].title).not.toContain("FWH");
    });
  });
});

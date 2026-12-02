import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { db } from "@/lib/db";
import { createTestUser, createTestProject, cleanupTestUser } from "@/test/helpers";
import { CardCreateSchema } from "@/lib/validation/cards";
import {
  FALLBACK_DEDUPE_WINDOW_MS,
  extractProjectKeyFromRecipient,
  extractSenderEmail,
  processInboundEmail,
  validateWebhookAuthVerdicts,
} from "../inboundEmail";

describe("Inbound Email", () => {
  let ownerId: string;
  let memberId: string;
  let strangerId: string;
  let projectId: string;
  let projectKey: string;

  beforeEach(async () => {
    const ownerRes = await createTestUser(`inbound-owner-${Date.now()}`);
    ownerId = ownerRes.user.id;

    const memberRes = await createTestUser(`inbound-member-${Date.now()}`);
    memberId = memberRes.user.id;

    const strangerRes = await createTestUser(`inbound-stranger-${Date.now()}`);
    strangerId = strangerRes.user.id;

    const project = await createTestProject(ownerId, "Inbound Email Test Project");
    projectId = project.id;
    projectKey = project.key;

    // Create Backlog and Done columns
    await db.column.create({
      data: {
        projectId,
        name: "Backlog",
        group: "BACKLOG",
        order: 1,
      },
    });

    await db.column.create({
      data: {
        projectId,
        name: "Done",
        group: "COMPLETED",
        isDone: true,
        order: 2,
      },
    });

    // Add member to project
    await db.projectMember.create({
      data: {
        projectId,
        userId: memberId,
        role: "MEMBER",
      },
    });
  });

  afterEach(async () => {
    await cleanupTestUser(ownerId);
    await cleanupTestUser(memberId);
    await cleanupTestUser(strangerId);
  });

  describe("recipient and sender extractors", () => {
    it("extracts project key only from local domains when INBOUND_EMAIL_DOMAIN is unset", () => {
      expect(extractProjectKeyFromRecipient("opm+FOO@opm.local")).toBe("FOO");
      expect(extractProjectKeyFromRecipient("task+BAR@opm.local")).toBe("BAR");
      expect(extractProjectKeyFromRecipient("BAZ@localhost")).toBe("BAZ");
      expect(extractProjectKeyFromRecipient("Team Board <opm+ALPHA@mail.opm.local>")).toBe("ALPHA");
      expect(extractProjectKeyFromRecipient("alice@x.com, opm+BETA@opm.local")).toBe("BETA");
      // Third-party and arbitrary inbound.* domains must NOT match when unconfigured
      expect(extractProjectKeyFromRecipient("task+BAR@example.com")).toBeNull();
      expect(extractProjectKeyFromRecipient("BAZ@inbound.domain.com")).toBeNull();
      expect(extractProjectKeyFromRecipient("Team Board <opm+ALPHA@domain.com>")).toBeNull();
      expect(extractProjectKeyFromRecipient("invalid")).toBeNull();
      expect(extractProjectKeyFromRecipient("")).toBeNull();
    });

    it("extracts clean email address from sender string and prevents display-name angle-bracket spoofing", () => {
      expect(extractSenderEmail("user@example.com")).toBe("user@example.com");
      expect(extractSenderEmail("Alice Smith <ALICE@EXAMPLE.COM>")).toBe("alice@example.com");
      expect(extractSenderEmail('"<owner@corp.com>" <attacker@evil.com>')).toBe("attacker@evil.com");
      expect(extractSenderEmail("Attacker <attacker@evil.com> (<owner@corp.com>)")).toBe("attacker@evil.com");
      expect(extractSenderEmail('"<owner@corp.com>"@evil.com')).toBe('"<owner@corp.com>"@evil.com');
      expect(extractSenderEmail("<attacker@evil.com>, <owner@corp.com>")).toBeNull();
      expect(extractSenderEmail('"Smith, John" <john@example.com>')).toBe("john@example.com");
      expect(extractSenderEmail("")).toBeNull();
    });

    it("extracts project key resolving plus addresses and direct addresses across mailboxes when domain is configured", () => {
      process.env.INBOUND_EMAIL_DOMAIN = "inbound.example.com";
      try {
        expect(extractProjectKeyFromRecipient("bob+news@gmail.com, opm+PROJ@inbound.example.com")).toBe("PROJ");
        expect(extractProjectKeyFromRecipient("alice@x.com, PROJ@inbound.example.com")).toBe("PROJ");
        expect(extractProjectKeyFromRecipient('"Smith, John" <PROJ@inbound.example.com>')).toBe("PROJ");
        expect(extractProjectKeyFromRecipient("Bob :) <bob@x.com>, opm+PROJ@inbound.example.com")).toBe("PROJ");
        expect(extractProjectKeyFromRecipient("Unbalanced (paren, PROJ@inbound.example.com")).toBe("PROJ");
      } finally {
        delete process.env.INBOUND_EMAIL_DOMAIN;
      }
    });

    it("strictly isolates matching to configured INBOUND_EMAIL_DOMAIN when set", () => {
      process.env.INBOUND_EMAIL_DOMAIN = "inbound.example.com";
      try {
        // Stray addresses on other domains are ignored even if they have task+/opm+ or direct keys
        expect(extractProjectKeyFromRecipient("task+personal@gmail.com, PROJ@inbound.example.com")).toBe("PROJ");
        expect(extractProjectKeyFromRecipient("ops@acme.com, bob+news@gmail.com")).toBeNull();
        expect(extractProjectKeyFromRecipient("PROJ+urgent@inbound.example.com")).toBe("PROJ");
        expect(extractProjectKeyFromRecipient("opm+OTHER@inbound.example.com")).toBe("OTHER");
      } finally {
        delete process.env.INBOUND_EMAIL_DOMAIN;
      }
    });

    it("does not match arbitrary domains, task+ tags, or substring 'opm' when INBOUND_EMAIL_DOMAIN is not set", () => {
      expect(extractProjectKeyFromRecipient("bob@shopmail.com, PROJ@inbound.example.com")).toBeNull();
      expect(extractProjectKeyFromRecipient("task+personal@gmail.com")).toBeNull();
      expect(extractProjectKeyFromRecipient("ops@acme.com")).toBeNull();
      expect(extractProjectKeyFromRecipient("bob+news@gmail.com")).toBeNull();
      expect(extractProjectKeyFromRecipient("task+personal@gmail.com, PROJ@opm.local")).toBe("PROJ");
    });
  });

  describe("processInboundEmail", () => {
    it("creates a card in the backlog column when sender is project owner", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Implement OAuth refresh",
        text: "Make sure refresh tokens rotate properly.",
      });

      expect(result.success).toBe(true);
      expect(result.card).toBeDefined();
      expect(result.card?.title).toBe("Implement OAuth refresh");
      expect(result.card?.identifier).toBe(`${projectKey}-1`);

      const card = await db.card.findUnique({
        where: { id: result.card!.id },
        include: { column: true, activities: true },
      });
      expect(card).toBeDefined();
      expect(card?.column.group).toBe("BACKLOG");
      expect(card?.description).toBe("Make sure refresh tokens rotate properly.");
      expect(card?.activities.some((a) => a.type === "card_created")).toBe(true);
    });

    it("converts HTML email body to Markdown", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Card from rich HTML email",
        html: "<p>Hello <strong>team</strong>! Here is a <a href='https://example.com'>link</a>.</p>",
      });

      expect(result.success).toBe(true);
      const card = await db.card.findUnique({ where: { id: result.card!.id } });
      expect(card?.description).toContain("**team**");
      expect(card?.description).toContain("[link](https://example.com)");
    });

    it("allows a project member to create a card via inbound email", async () => {
      const member = await db.user.findUnique({ where: { id: memberId } });

      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: member!.email,
        subject: "Card created by member",
        text: "Member contribution.",
      });

      expect(result.success).toBe(true);
      expect(result.card?.title).toBe("Card created by member");
    });

    it("rejects an inbound email from a registered user who is not a project member", async () => {
      const stranger = await db.user.findUnique({ where: { id: strangerId } });

      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: stranger!.email,
        subject: "Spam card attempt",
        text: "Should be rejected.",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("Inbound email rejected");
    });

    it("rejects an inbound email from an unknown email address", async () => {
      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: "outsider@evil.com",
        subject: "External message",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("Inbound email rejected");
    });

    it("rejects when project key cannot be found", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const result = await processInboundEmail({
        to: `opm+NONEXISTENT@opm.local`,
        from: owner!.email,
        subject: "Valid title",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("Inbound email rejected");
    });

    it("rejects an inbound email from a user who only has VIEWER access", async () => {
      const viewerRes = await createTestUser(`inbound-viewer-${Date.now()}`);
      await db.projectMember.create({
        data: {
          projectId,
          userId: viewerRes.user.id,
          role: "VIEWER",
        },
      });

      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: viewerRes.user.email,
        subject: "Viewer attempt to create card",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("Inbound email rejected");
      await cleanupTestUser(viewerRes.user.id);
    });

    it("disambiguates identical project keys across different owners", async () => {
      const ownerBRes = await createTestUser(`inbound-owner-b-${Date.now()}`);
      const projectB = await db.project.create({
        data: {
          userId: ownerBRes.user.id,
          name: "Project B Same Key",
          key: projectKey,
          color: "#3b82f6",
        },
      });
      await db.column.create({
        data: {
          projectId: projectB.id,
          name: "Backlog",
          group: "BACKLOG",
          order: 1,
        },
      });

      const resultB = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: ownerBRes.user.email,
        subject: "Card in Owner B project",
      });

      expect(resultB.success).toBe(true);
      expect(resultB.card?.projectId).toBe(projectB.id);
      expect(resultB.card?.projectId).not.toBe(projectId);

      await cleanupTestUser(ownerBRes.user.id);
    });

    it("strips script, style, head and title elements from HTML emails", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "HTML with styling and scripts",
        html: `<html><head><title>Ignore title</title><style>body { color: red; }</style><script>alert('bad');</script></head><body><p>Real content here</p></body></html>`,
      });

      expect(result.success).toBe(true);
      const card = await db.card.findUnique({ where: { id: result.card!.id } });
      expect(card?.description).toContain("Real content here");
      expect(card?.description).not.toContain("Ignore title");
      expect(card?.description).not.toContain("color: red");
      expect(card?.description).not.toContain("alert");
    });

    it("allocates next card number starting from maxCard + 1", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      // Create card with number 10
      await db.card.create({
        data: {
          projectId,
          columnId: (await db.column.findFirst({ where: { projectId } }))!.id,
          title: "Pre-existing card 10",
          number: 10,
          order: 1000,
        },
      });

      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "New sequential card",
        text: "Should be number 11",
      });

      expect(result.success).toBe(true);
      expect(result.card?.number).toBe(11);
      expect(result.card?.identifier).toBe(`${projectKey}-11`);
    });

    it("rejects when multiple accessible projects match key to prevent ambiguous routing", async () => {
      // A different owner creates a project with the same key, and memberId is a member of both
      const secondProject = await db.project.create({
        data: {
          userId: strangerId,
          name: "Conflicting Key Project",
          key: projectKey,
          color: "#e11d48",
        },
      });
      await db.projectMember.create({
        data: {
          projectId: secondProject.id,
          userId: memberId,
          role: "MEMBER",
        },
      });

      const member = await db.user.findUnique({ where: { id: memberId } });
      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: member!.email,
        subject: "Ambiguous card destination",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("multiple candidate projects found");
    });

    it("creates card when sender has ADMIN role on project", async () => {
      const adminRes = await createTestUser(`inbound-admin-${Date.now()}`);
      await db.projectMember.create({
        data: {
          projectId,
          userId: adminRes.user.id,
          role: "ADMIN",
        },
      });

      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: adminRes.user.email,
        subject: "Admin created card",
      });

      expect(result.success).toBe(true);
      expect(result.card?.title).toBe("Admin created card");

      await cleanupTestUser(adminRes.user.id);
    });

    it("routes unambiguously when sender is VIEWER on one project and MEMBER on another with same key", async () => {
      // Create second project with same key where sender is VIEWER
      const viewerProject = await db.project.create({
        data: {
          userId: strangerId,
          name: "Viewer Project With Same Key",
          key: projectKey,
          color: "#0284c7",
        },
      });
      await db.column.create({
        data: {
          projectId: viewerProject.id,
          name: "Viewer Backlog",
          group: "BACKLOG",
          order: 1,
        },
      });
      await db.projectMember.create({
        data: {
          projectId: viewerProject.id,
          userId: memberId,
          role: "VIEWER",
        },
      });

      const member = await db.user.findUnique({ where: { id: memberId } });
      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: member!.email,
        subject: "Disambiguated member card",
      });

      expect(result.success).toBe(true);
      expect(result.card?.projectId).toBe(projectId);
    });

    it("rejects archived projects with matching key", async () => {
      await db.project.update({
        where: { id: projectId },
        data: { isArchived: true },
      });

      const owner = await db.user.findUnique({ where: { id: ownerId } });
      const result = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Card for archived project",
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("project not found or sender unauthorized");
    });

    it("sets completedAt when card is placed in a done column", async () => {
      // Create project where all columns are completed
      const doneProject = await db.project.create({
        data: {
          userId: ownerId,
          name: "All Done Project",
          key: "ALLDONE",
          color: "#10b981",
        },
      });
      const doneCol = await db.column.create({
        data: {
          projectId: doneProject.id,
          name: "Completed",
          group: "COMPLETED",
          isDone: true,
          order: 1,
        },
      });

      const owner = await db.user.findUnique({ where: { id: ownerId } });
      const result = await processInboundEmail({
        to: `opm+ALLDONE@opm.local`,
        from: owner!.email,
        subject: "Done card from email",
      });

      expect(result.success).toBe(true);
      const card = await db.card.findUnique({ where: { id: result.card!.id } });
      expect(card?.columnId).toBe(doneCol.id);
      expect(card?.completedAt).not.toBeNull();
    });

    it("falls back to Untitled Email when subject is empty and truncates when exceeding MAX_TITLE_LENGTH", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const resBlank = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "   ",
      });
      expect(resBlank.success).toBe(true);
      expect(resBlank.card?.title).toBe("Untitled Email");

      const longSubject = "A".repeat(600);
      const resLong = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: longSubject,
      });
      expect(resLong.success).toBe(true);
      expect(resLong.card?.title.length).toBeLessThanOrEqual(500);
    });

    it("prevents duplicate card creation when same delivery is retried", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const payload = {
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Idempotent card creation",
        text: "Relay delivery retry testing",
        messageId: "<unique-msg-id-123@example.com>",
      };

      const firstRes = await processInboundEmail(payload);
      expect(firstRes.success).toBe(true);
      expect(firstRes.duplicate).toBeUndefined();

      const secondRes = await processInboundEmail(payload);
      expect(secondRes.success).toBe(true);
      expect(secondRes.duplicate).toBe(true);
      expect(secondRes.card?.id).toBe(firstRes.card?.id);

      const count = await db.card.count({ where: { projectId, messageId: "<unique-msg-id-123@example.com>" } });
      expect(count).toBe(1);
    });

    it("extracts project key and routes email when destination address is in CC", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const res = await processInboundEmail({
        to: "alice@acme.com",
        cc: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Card routed via CC",
        text: "Target key was present in CC",
      });

      expect(res.success).toBe(true);
      expect(res.card?.title).toBe("Card routed via CC");
    });

    it("rejects payloads exceeding the body size limit", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const hugeText = "X".repeat(1024 * 1024 + 50);
      const res = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Oversized email",
        text: hugeText,
      });

      expect(res.success).toBe(false);
      expect(res.error).toContain("body exceeds maximum size limit");
    });

    it("creates card using sessionUser without re-parsing from header", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const res = await processInboundEmail(
        {
          to: `opm+${projectKey}@opm.local`,
          from: "arbitrary-from-ignored",
          subject: "Card via sessionUser",
        },
        { id: owner!.id, email: owner!.email }
      );

      expect(res.success).toBe(true);
      expect(res.card?.title).toBe("Card via sessionUser");
    });

    it("deduplicates omitted messageId within window while allowing recurring identical emails later", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const recurringPayload = {
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Weekly status reminder",
        text: "Please submit your weekly timesheet.",
      };

      const firstRes = await processInboundEmail(recurringPayload);
      expect(firstRes.success).toBe(true);
      expect(firstRes.duplicate).toBeUndefined();

      // Immediate retry within FALLBACK_DEDUPE_WINDOW_MS is deduplicated
      const immediateRetry = await processInboundEmail(recurringPayload);
      expect(immediateRetry.success).toBe(true);
      expect(immediateRetry.duplicate).toBe(true);
      expect(immediateRetry.card?.id).toBe(firstRes.card?.id);

      // Advance clock outside the fallback dedupe bucket
      const dateSpy = vi.spyOn(Date, "now").mockReturnValue(Date.now() + FALLBACK_DEDUPE_WINDOW_MS);
      try {
        const nextWeekRes = await processInboundEmail(recurringPayload);
        expect(nextWeekRes.success).toBe(true);
        expect(nextWeekRes.duplicate).toBeUndefined();
        expect(nextWeekRes.card?.id).not.toBe(firstRes.card?.id);
      } finally {
        dateSpy.mockRestore();
      }
    });

    it("strips remote images from HTML and markdown emails to block tracking pixels", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });

      const htmlRes = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Email with tracking pixel",
        html: `<p>Hello team</p><img src="https://tracker.evil.com/open.gif?id=42" width="1" height="1" /><img src="https://cdn.example.com/chart.png" alt="Architecture" />`,
      });

      expect(htmlRes.success).toBe(true);
      const htmlCard = await db.card.findUnique({ where: { id: htmlRes.card!.id } });
      expect(htmlCard?.description).toContain("Hello team");
      expect(htmlCard?.description).toContain("[Image: Architecture]");
      expect(htmlCard?.description).not.toContain("tracker.evil.com");
      expect(htmlCard?.description).not.toContain("![");

      const textRes = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Plain text with markdown image",
        text: "See ![pixel](https://tracker.evil.com/px.png) and ![](//cdn.evil.com/a.gif) and ![a [b] c](https://tracker.evil.com/nested.gif) and ![ref-image][1] details.\n\n[TODO]: call Bob\n\nSee [the doc][2]\n\n[2]: https://docs.example.com/spec",
      });

      expect(textRes.success).toBe(true);
      const textCard = await db.card.findUnique({ where: { id: textRes.card!.id } });
      expect(textCard?.description).not.toContain("tracker.evil.com");
      expect(textCard?.description).not.toContain("![");
      expect(textCard?.description).toContain("[Image: pixel]");
      expect(textCard?.description).toContain("[Image: a [b] c]");
      expect(textCard?.description).toContain("[Image: ref-image]");
      expect(textCard?.description).toContain("[TODO]: call Bob");
      expect(textCard?.description).toContain("[2]: https://docs.example.com/spec");
    });

    it("handles large bracket-heavy text bodies in linear time without stalling", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });
      const started = Date.now();
      const res = await processInboundEmail({
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Bracket heavy body",
        text: "[\n".repeat(40_000),
      });
      const elapsedMs = Date.now() - started;

      expect(res.success).toBe(true);
      expect(elapsedMs).toBeLessThan(2000);
    });

    it("short-circuits validateWebhookAuthVerdicts on exact DMARC pass even with SPF softfail", () => {
      const verdict = validateWebhookAuthVerdicts({
        to: `opm+${projectKey}@opm.local`,
        from: "alice@example.com",
        dmarc: "pass",
        spf: "softfail",
      });
      expect(verdict).toEqual({ valid: true });
    });

    it("allows aligned DKIM pass when dmarc and spf are none/neutral, but rejects explicit dmarc fail", () => {
      expect(
        validateWebhookAuthVerdicts({
          to: `opm+${projectKey}@opm.local`,
          from: "alice@example.com",
          dmarc: "none",
          spf: "none",
          dkim: "{@mail.example.com : pass}",
        }),
      ).toEqual({ valid: true });

      const failed = validateWebhookAuthVerdicts({
        to: `opm+${projectKey}@opm.local`,
        from: "alice@example.com",
        dmarc: "fail",
        spf: "none",
        dkim: "{@mail.example.com : pass}",
      });
      expect(failed.valid).toBe(false);
    });

    it("accepts mixed DKIM signatures when an aligned signature passes and rejects when only an unaligned one passes", () => {
      // SendGrid composite: aligned corp.com passes while esp.example fails
      expect(
        validateWebhookAuthVerdicts({
          to: `opm+${projectKey}@opm.local`,
          from: "alice@corp.com",
          dmarc: "none",
          dkim: "{@corp.com : pass}, {@esp.example : fail}",
        })
      ).toEqual({ valid: true });

      // SendGrid composite: aligned corp.com fails while third-party esp.example passes -> must reject
      const compositeRejected = validateWebhookAuthVerdicts({
        to: `opm+${projectKey}@opm.local`,
        from: "alice@corp.com",
        dmarc: "none",
        dkim: "{@corp.com : fail}, {@esp.example : pass}",
      });
      expect(compositeRejected.valid).toBe(false);

      // Authentication-Results: aligned corp.com passes while esp.example fails
      expect(
        validateWebhookAuthVerdicts({
          to: `opm+${projectKey}@opm.local`,
          from: "alice@corp.com",
          dmarc: "none",
          dkim: "dkim=pass header.d=corp.com; dkim=fail header.d=esp.example",
        })
      ).toEqual({ valid: true });

      // Authentication-Results: aligned corp.com fails while third-party esp.example passes -> must reject
      const authResRejected = validateWebhookAuthVerdicts({
        to: `opm+${projectKey}@opm.local`,
        from: "alice@corp.com",
        dmarc: "none",
        dkim: "dkim=fail header.d=corp.com; dkim=pass header.d=esp.example",
      });
      expect(authResRejected.valid).toBe(false);
    });

    it("routes multi-address recipients on the inbound domain to the matching project", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });
      const res = await processInboundEmail({
        to: `support@opm.local, opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "Multi-recipient routing",
        text: "Routed via second recipient",
      });
      expect(res.success).toBe(true);
      expect(res.card?.projectId).toBe(projectId);
    });

    it("uses deterministic hourly fallback hash bucket for deduplication when messageId is omitted", async () => {
      const owner = await db.user.findUnique({ where: { id: ownerId } });
      const payload = {
        to: `opm+${projectKey}@opm.local`,
        from: owner!.email,
        subject: "No messageId retry",
        text: "Same body within same hour",
      };

      const first = await processInboundEmail(payload);
      expect(first.success).toBe(true);
      const firstCard = await db.card.findUnique({ where: { id: first.card!.id } });
      expect(firstCard?.messageId).toMatch(/^hash:[a-f0-9]+:\d+$/);

      const second = await processInboundEmail(payload);
      expect(second.success).toBe(true);
      expect(second.duplicate).toBe(true);
      expect(second.card?.id).toBe(first.card?.id);
    });

    it("rejects user-supplied messageId in public CardCreateSchema", () => {
      const res = CardCreateSchema.safeParse({
        projectId,
        columnId: "col-1",
        title: "Normal user card",
        messageId: "<spoofed-msg-id@example.com>",
      });
      expect(res.success).toBe(false);
    });
  });
});

import { DISCORD_MAX_EMBED_FIELD_VALUE, getAppBaseUrl, type DiscordEmbed } from "./discord";

const DISCORD_WEBHOOK_HOSTS = new Set([
  "discord.com",
  "discordapp.com",
  "ptb.discord.com",
  "canary.discord.com",
]);

const DISCORD_WEBHOOK_PATH_RE = /^\/api\/(?:v\d+\/)?webhooks\/\d+\/[A-Za-z0-9._-]+\/?$/;

const MAX_EMBED_TITLE_LEN = 256;
const MAX_EMBED_DESCRIPTION_LEN = 1000;

export function isDiscordWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (!DISCORD_WEBHOOK_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return DISCORD_WEBHOOK_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

export interface DiscordWebhookEventContext {
  event: string;
  timestamp: string;
  project: { id: string; name: string; key: string } | null;
  card?: {
    id: string;
    number: number;
    title: string;
    priority?: string | null;
    points?: number | null;
    column?: { name: string } | null;
  } | null;
  actor?: { name: string | null; email: string } | null;
  fromValue?: string | null;
  toValue?: string | null;
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen - 3) + "...";
}

function eventColor(event: string): number {
  if (event === "card_created" || event === "project_created" || event === "unarchived") {
    return 0x22c55e; // Emerald
  }
  if (event === "moved" || event === "project_changed") {
    return 0x3b82f6; // Blue
  }
  if (event === "priority_changed" || event === "archived") {
    return 0xf59e0b; // Amber
  }
  return 0x5865f2; // Discord Blurple
}

function formatEventDetails(ctx: DiscordWebhookEventContext): {
  title: string;
  description?: string;
} {
  const cardPrefix =
    ctx.project && ctx.card ? `${ctx.project.key}-${ctx.card.number}` : null;
  const cardLabel = cardPrefix && ctx.card ? `${cardPrefix}: ${ctx.card.title}` : null;
  const projectLabel = ctx.project ? `${ctx.project.name} (${ctx.project.key})` : "Project";
  const from = ctx.fromValue?.trim();
  const to = ctx.toValue?.trim();

  switch (ctx.event) {
    case "project_created":
      return {
        title: `Project created: ${projectLabel}`,
        description: to ? `Created **${to}**` : undefined,
      };
    case "card_created":
      return {
        title: cardLabel ? `Card created — ${cardLabel}` : `Card created in ${projectLabel}`,
        description: to && !ctx.card ? `**${to}**` : undefined,
      };
    case "moved":
      return {
        title: cardLabel ? `Card moved — ${cardLabel}` : `Card moved in ${projectLabel}`,
        description: from && to ? `Moved from **${from}** to **${to}**` : to ? `Moved to **${to}**` : undefined,
      };
    case "project_changed":
      return {
        title: cardLabel ? `Card moved across projects — ${cardLabel}` : `Card transferred — ${projectLabel}`,
        description: from && to ? `Moved from **${from}** to **${to}**` : to ? `Moved to **${to}**` : undefined,
      };
    case "priority_changed":
      return {
        title: cardLabel ? `Priority changed — ${cardLabel}` : `Priority changed in ${projectLabel}`,
        description: from && to ? `Priority changed from **${from}** to **${to}**` : to ? `Priority set to **${to}**` : undefined,
      };
    case "title_changed":
      return {
        title: cardLabel ? `Title updated — ${cardLabel}` : `Title updated in ${projectLabel}`,
        description: from && to ? `Renamed from **${from}** to **${to}**` : to ? `Renamed to **${to}**` : undefined,
      };
    case "description_changed":
      return {
        title: cardLabel ? `Description updated — ${cardLabel}` : `Description updated in ${projectLabel}`,
      };
    case "points_changed":
      return {
        title: cardLabel ? `Points updated — ${cardLabel}` : `Points updated in ${projectLabel}`,
        description: from && to ? `Points changed from **${from}** to **${to}**` : to ? `Points set to **${to}**` : undefined,
      };
    case "due_date_changed":
      return {
        title: cardLabel ? `Due date updated — ${cardLabel}` : `Due date updated in ${projectLabel}`,
        description: from && to ? `Due date changed from **${from}** to **${to}**` : to ? `Due date set to **${to}**` : "Due date cleared",
      };
    case "type_changed":
      return {
        title: cardLabel ? `Type changed — ${cardLabel}` : `Type changed in ${projectLabel}`,
        description: from && to ? `Type changed from **${from}** to **${to}**` : to ? `Type set to **${to}**` : "Type cleared",
      };
    case "label_added":
      return {
        title: cardLabel ? `Label added — ${cardLabel}` : `Label added in ${projectLabel}`,
        description: to ? `Added label **${to}**` : undefined,
      };
    case "label_removed":
      return {
        title: cardLabel ? `Label removed — ${cardLabel}` : `Label removed in ${projectLabel}`,
        description: from ? `Removed label **${from}**` : to ? `Removed label **${to}**` : undefined,
      };
    case "assigned":
      return {
        title: cardLabel ? `Assignee added — ${cardLabel}` : `Assignee added in ${projectLabel}`,
        description: to ? `Assigned to **${to}**` : undefined,
      };
    case "unassigned":
      return {
        title: cardLabel ? `Assignee removed — ${cardLabel}` : `Assignee removed in ${projectLabel}`,
        description: from ? `Unassigned **${from}**` : to ? `Unassigned **${to}**` : undefined,
      };
    case "comment_added":
      return {
        title: cardLabel ? `New comment — ${cardLabel}` : `New comment in ${projectLabel}`,
        description: to || undefined,
      };
    case "archived":
      return {
        title: cardLabel ? `Card archived — ${cardLabel}` : `Card archived in ${projectLabel}`,
      };
    case "unarchived":
      return {
        title: cardLabel ? `Card restored — ${cardLabel}` : `Card restored in ${projectLabel}`,
      };
    default: {
      const readable = ctx.event.replace(/_/g, " ");
      return {
        title: cardLabel ? `${readable} — ${cardLabel}` : `${readable} — ${projectLabel}`,
        description: from && to ? `**${from}** → **${to}**` : to || from || undefined,
      };
    }
  }
}

export function formatDiscordEventWebhookPayload(ctx: DiscordWebhookEventContext): {
  embeds: DiscordEmbed[];
  allowed_mentions: { parse: string[] };
} {
  const details = formatEventDetails(ctx);
  const baseUrl = getAppBaseUrl();
  const url =
    ctx.project && ctx.card
      ? `${baseUrl}/projects/${ctx.project.id}?card=${ctx.project.key}-${ctx.card.number}`
      : ctx.project
      ? `${baseUrl}/projects/${ctx.project.id}`
      : undefined;

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [];
  if (ctx.project) {
    fields.push({
      name: "Project",
      value: truncateText(ctx.project.name || ctx.project.key, DISCORD_MAX_EMBED_FIELD_VALUE),
      inline: true,
    });
  }
  if (ctx.card?.column?.name) {
    fields.push({
      name: "Status",
      value: truncateText(ctx.card.column.name, DISCORD_MAX_EMBED_FIELD_VALUE),
      inline: true,
    });
  }
  if (ctx.card?.priority && ctx.card.priority !== "NONE") {
    fields.push({
      name: "Priority",
      value: truncateText(ctx.card.priority, DISCORD_MAX_EMBED_FIELD_VALUE),
      inline: true,
    });
  }
  if (ctx.actor) {
    const actorName = ctx.actor.name || ctx.actor.email;
    if (actorName) {
      fields.push({
        name: "By",
        value: truncateText(actorName, DISCORD_MAX_EMBED_FIELD_VALUE),
        inline: true,
      });
    }
  }

  const embed: DiscordEmbed = {
    title: truncateText(details.title, MAX_EMBED_TITLE_LEN),
    ...(details.description ? { description: truncateText(details.description, MAX_EMBED_DESCRIPTION_LEN) } : {}),
    ...(url ? { url } : {}),
    color: eventColor(ctx.event),
    ...(fields.length > 0 ? { fields } : {}),
    footer: { text: "Open Project Manager" },
    timestamp: ctx.timestamp,
  };

  return {
    embeds: [embed],
    allowed_mentions: { parse: [] },
  };
}

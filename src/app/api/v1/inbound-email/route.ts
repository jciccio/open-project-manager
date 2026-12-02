import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { z } from "zod";
import { processInboundEmail, validateWebhookAuthVerdicts, MAX_RAW_INBOUND_BODY_BYTES } from "@/lib/inboundEmail";
import { getApiSession } from "@/lib/auth";

const inboundSchema = z.object({
  to: z.string().min(1),
  from: z.string().min(1),
  cc: z.string().optional(),
  subject: z.string().optional().default(""),
  text: z.string().optional(),
  html: z.string().optional(),
  spf: z.string().optional(),
  dkim: z.string().optional(),
  dmarc: z.string().optional(),
  messageId: z.string().optional(),
  message_id: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const configuredToken = process.env.INBOUND_EMAIL_TOKEN;
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const customHeaderToken = request.headers.get("x-inbound-token");

  let isWebhookAuthorized = false;
  if (configuredToken) {
    const bufConfigured = Buffer.from(configuredToken);
    for (const token of [customHeaderToken, bearerToken]) {
      if (token) {
        const bufProvided = Buffer.from(token);
        if (bufProvided.length === bufConfigured.length && crypto.timingSafeEqual(bufProvided, bufConfigured)) {
          isWebhookAuthorized = true;
          break;
        }
      }
    }
  }

  let sessionUser: { id: string; email: string } | null = null;
  if (!isWebhookAuthorized) {
    const session = await getApiSession(request);
    if (session && session.email) {
      sessionUser = { id: session.userId, email: session.email };
    }
  }

  if (!isWebhookAuthorized && !sessionUser) {
    return NextResponse.json(
      { error: "Unauthorized: valid Bearer token or configured INBOUND_EMAIL_TOKEN required" },
      { status: 401 }
    );
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_RAW_INBOUND_BODY_BYTES) {
    return NextResponse.json(
      { success: false, accepted: false, error: "Inbound email rejected: email body exceeds maximum size limit" },
      { status: 200 }
    );
  }

  let body: unknown;
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_RAW_INBOUND_BODY_BYTES) {
      return NextResponse.json(
        { success: false, accepted: false, error: "Inbound email rejected: email body exceeds maximum size limit" },
        { status: 200 }
      );
    }
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = inboundSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid inbound email payload", details: parsed.error.format() },
      { status: 400 }
    );
  }

  let payloadData = parsed.data;
  if (sessionUser) {
    // If authenticated via user session, ignore client-provided `from` to prevent spoofing,
    // and ignore client-provided `messageId` / `message_id` to prevent dedupe pre-poisoning
    payloadData = {
      ...payloadData,
      from: sessionUser.email,
      messageId: undefined,
      message_id: undefined,
    };
  }

  if (!sessionUser) {
    const authCheck = validateWebhookAuthVerdicts(payloadData);
    if (!authCheck.valid) {
      return NextResponse.json(
        { success: false, accepted: false, error: authCheck.error },
        { status: 200 }
      );
    }
  }

  try {
    const result = await processInboundEmail(payloadData, sessionUser);
    if (!result.success) {
      if (result.internalError) {
        return NextResponse.json(
          { error: result.error || "Failed to process inbound email" },
          { status: 500 }
        );
      }
      return NextResponse.json({ success: false, error: result.error, accepted: false }, { status: 200 });
    }

    if (result.duplicate) {
      return NextResponse.json(
        { success: true, accepted: true, duplicate: true, data: result.card },
        { status: 200 }
      );
    }

    return NextResponse.json({ success: true, accepted: true, data: result.card }, { status: 201 });
  } catch (error) {
    console.error("Error processing inbound email:", error);
    return NextResponse.json(
      { error: "Failed to process inbound email" },
      { status: 500 }
    );
  }
}

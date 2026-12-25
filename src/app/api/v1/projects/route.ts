import { NextRequest, NextResponse } from "next/server";
import { getApiSession } from "@/lib/auth";
import { getProjects, createProject } from "@/lib/services/projects";
import { serviceErrorResponse } from "@/lib/api/serviceErrorResponse";
import { ProjectSortApiSchema, ProjectStatusFilterApiSchema } from "@/lib/validation/projects";
import { parseInput } from "@/lib/validation/errors";

export async function GET(request: NextRequest) {
  const session = await getApiSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawStatus = searchParams.get("status");
  const rawSort = searchParams.get("sort");

  let sort;
  if (rawSort !== null) {
    const parsedSort = parseInput(ProjectSortApiSchema, rawSort);
    if (!parsedSort.success) {
      return NextResponse.json({ error: parsedSort.error }, { status: 400 });
    }
    sort = parsedSort.data;
  }

  if (rawStatus !== null) {
    const parsedStatus = parseInput(ProjectStatusFilterApiSchema, rawStatus);
    if (!parsedStatus.success) {
      return NextResponse.json({ error: parsedStatus.error }, { status: 400 });
    }
    const res = await getProjects(session.userId, { status: parsedStatus.data, sort });
    if (!res.success) {
      return serviceErrorResponse(res);
    }
    return NextResponse.json({ success: true, data: res.data });
  }

  const isArchived = searchParams.get("archived") === "true";

  const res = await getProjects(session.userId, { isArchived, sort });
  if (!res.success) {
    return serviceErrorResponse(res);
  }

  return NextResponse.json({ success: true, data: res.data });
}

export async function POST(request: NextRequest) {
  const session = await getApiSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const res = await createProject(
      {
        name: body.name,
        description: body.description,
        color: body.color,
      },
      session.userId
    );

    if (!res.success) {
      return serviceErrorResponse(res);
    }

    return NextResponse.json({ success: true, data: res.data }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
}

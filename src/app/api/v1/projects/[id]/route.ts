import { NextRequest, NextResponse } from "next/server";
import { getApiSession } from "@/lib/auth";
import { getProjectById, updateProject, deleteProject } from "@/lib/services/projects";
import { serviceErrorResponse } from "@/lib/api/serviceErrorResponse";

interface Props {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: Props) {
  const session = await getApiSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const res = await getProjectById(id, session.userId);
  if (!res.success) {
    return serviceErrorResponse(res);
  }

  return NextResponse.json({ success: true, data: res.data });
}

export async function PUT(request: NextRequest, { params }: Props) {
  const session = await getApiSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  try {
    const body = await request.json();
    const res = await updateProject(
      id,
      {
        name: body.name,
        description: body.description,
        color: body.color,
        visibility: body.visibility,
        status: body.status,
        statusNote: body.statusNote,
        rank: body.rank,
      },
      session.userId
    );
    if (!res.success) {
      return serviceErrorResponse(res);
    }
    return NextResponse.json({ success: true, data: res.data });
  } catch (err) {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest, { params }: Props) {
  const session = await getApiSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const res = await deleteProject(id, session.userId);
  if (!res.success) {
    return serviceErrorResponse(res);
  }

  return NextResponse.json({ success: true });
}

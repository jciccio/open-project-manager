import { NextRequest, NextResponse } from "next/server";
import { getApiSession } from "@/lib/auth";
import { reorderProjects } from "@/lib/services/projects";
import { ProjectReorderSchema } from "@/lib/validation/projects";
import { parseInput } from "@/lib/validation/errors";
import { serviceErrorResponse } from "@/lib/api/serviceErrorResponse";

export async function POST(request: NextRequest) {
  const session = await getApiSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const parsed = parseInput(ProjectReorderSchema, await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const res = await reorderProjects(parsed.data.items, session.userId);
    if (!res.success) {
      return serviceErrorResponse(res);
    }

    return NextResponse.json({ success: true, count: res.data?.count ?? parsed.data.items.length });
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
}

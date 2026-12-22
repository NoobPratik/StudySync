import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getApiUser } from "@/lib/session";
import { logError, logWarn } from "@/lib/logger";
import {
  createNoteToolExecutor,
  MATH_COMPUTE_TOOL,
  NOTE_READER_TOOLS,
  type OpenedNoteRef,
} from "@/lib/note-tools";

const ALLOWED_TOOL_NAMES = new Set(
  [...NOTE_READER_TOOLS, MATH_COMPUTE_TOOL].map((t) => t.function.name),
);

const openedNoteSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  fileName: z.string(),
  subjectName: z.string().nullable(),
});

const toolCallInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  arguments: z.union([z.string(), z.record(z.string(), z.unknown())]).optional().default({}),
});

const toolsRequestSchema = z.object({
  termId: z.string().optional(),
  subjectId: z.string().nullable().optional(),
  openedNotes: z.array(openedNoteSchema).max(40).optional().default([]),
  calls: z.array(toolCallInputSchema).min(1).max(12).optional(),
  // Optional single-call convenience fields
  id: z.string().optional(),
  name: z.string().min(1).optional(),
  arguments: z.union([z.string(), z.record(z.string(), z.unknown())]).optional(),
});

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = toolsRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid tool request" },
        { status: 400 },
      );
    }

    const { termId, subjectId, openedNotes, calls, id, name, arguments: singleArgs } =
      parsed.data;

    const callList =
      calls && calls.length > 0
        ? calls
        : name
          ? [{ id: id || "call_0", name, arguments: singleArgs ?? {} }]
          : [];

    if (callList.length === 0) {
      return NextResponse.json(
        { error: "At least one tool call is required" },
        { status: 400 },
      );
    }

    const executor = createNoteToolExecutor({
      userId: user.id,
      termId,
      subjectId: subjectId ?? null,
      initialOpenedNotes: openedNotes as OpenedNoteRef[],
    });

    const results: Array<{
      toolCallId: string;
      name: string;
      resultJson: string;
      summary: string;
    }> = [];

    for (let i = 0; i < callList.length; i++) {
      const tc = callList[i];
      const toolCallId = tc.id || `call_${i}`;
      if (!ALLOWED_TOOL_NAMES.has(tc.name)) {
        logWarn("ai_tools_api", "disallowed_tool_call", {
          userId: user.id,
          tool: tc.name,
        });
        results.push({
          toolCallId,
          name: tc.name,
          summary: `Unsupported tool ${tc.name}`,
          resultJson: JSON.stringify({ error: `Tool "${tc.name}" is not enabled.` }),
        });
        continue;
      }

      const exec = await executor.execute(tc.name, tc.arguments ?? {});
      results.push({
        toolCallId,
        name: tc.name,
        resultJson: exec.resultJson,
        summary: exec.summary,
      });
    }

    const updatedOpenedNotes = executor.getOpenedNotes();

    return NextResponse.json({
      results,
      openedNotes: updatedOpenedNotes,
      ...(callList.length === 1 && !calls
        ? {
            resultJson: results[0].resultJson,
            summary: results[0].summary,
          }
        : {}),
    });
  } catch (err) {
    logError("ai_tools_api", "execution_failed", {
      userId: user.id,
      error: err,
    });
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to execute AI tool",
      },
      { status: 400 },
    );
  }
}

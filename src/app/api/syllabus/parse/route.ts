import { NextRequest, NextResponse } from "next/server";
import { getApiUser } from "@/lib/session";
import { extractTextFromBuffer } from "@/lib/document-parser";
import { callAiChat, extractJsonFromAi, getUserAiConfig } from "@/lib/ai";

export interface ParsedSyllabusModule {
  name: string;
  topics: string[];
}

const HEADING_RE =
  /^(?:#{1,3}\s*)?(?:module|unit|chapter|section|block)\s*(?:\d+|[IVXLCDM]+)?(?:\s*[:\-–.]\s*|\s+)(.*)$/i;

function splitInlineTopics(raw: string): string[] {
  return raw
    .split(/[;\n]|,\s+(?=[A-Z0-9])/g)
    .map((s) => s.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((s) => s.length >= 2 && s.length <= 180);
}

function parseSyllabusDeterministically(rawText: string): ParsedSyllabusModule[] {
  const lines = rawText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^\[Page\s+\d+\]$/i.test(l));

  const modules: ParsedSyllabusModule[] = [];
  let current: ParsedSyllabusModule | null = null;

  for (const line of lines) {
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const fullHeading = line.replace(/^#{1,3}\s*/, "").trim();
      const colonIdx = fullHeading.indexOf(":");
      let modName = fullHeading;
      let inlineBody = "";
      if (colonIdx !== -1) {
        const afterColon = fullHeading.slice(colonIdx + 1).trim();
        const secondColon = afterColon.indexOf(":");
        if (secondColon !== -1 && afterColon.length > 60) {
          modName = `${fullHeading.slice(0, colonIdx).trim()}: ${afterColon.slice(0, secondColon).trim()}`;
          inlineBody = afterColon.slice(secondColon + 1).trim();
        } else if (afterColon.includes(",") && afterColon.length > 48) {
          modName = fullHeading.slice(0, colonIdx).trim();
          inlineBody = afterColon;
        }
      }

      if (current) modules.push(current);
      current = {
        name: modName.slice(0, 180),
        topics: inlineBody ? splitInlineTopics(inlineBody) : [],
      };
      continue;
    }

    if (!current) {
      current = { name: "Module 1: Core Syllabus", topics: [] };
    }

    const parts = splitInlineTopics(line);
    for (const p of parts) {
      if (!current.topics.includes(p)) {
        current.topics.push(p);
      }
    }
  }

  if (current) modules.push(current);

  return modules
    .map((m) => ({
      name: m.name,
      topics: m.topics.filter(Boolean).slice(0, 60),
    }))
    .filter((m) => m.topics.length > 0 || m.name.length > 0);
}

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const fd = await request.formData();
    const file = fd.get("file");
    const rawInputText = String(fd.get("text") || "").trim();
    const subjectName = String(fd.get("subjectName") || "Subject").trim();
    const wantAi = String(fd.get("useAi") || "false") === "true";

    let sourceText = rawInputText;
    if (file instanceof File && file.size > 0) {
      const buf = Buffer.from(await file.arrayBuffer());
      const extracted = await extractTextFromBuffer(
        buf,
        file.name,
        file.type || "application/octet-stream",
      );
      if (!extracted) {
        return NextResponse.json(
          { error: `Could not extract text from ${file.name}` },
          { status: 400 },
        );
      }
      sourceText = extracted;
    }

    if (!sourceText || sourceText.length < 5) {
      return NextResponse.json(
        { error: "Paste syllabus text or upload a syllabus file first." },
        { status: 400 },
      );
    }

    if (wantAi) {
      const cfg = await getUserAiConfig(user.id);
      if (cfg.aiEnabled) {
        try {
          const { content } = await callAiChat({
            userId: user.id,
            tier: "fast",
            jsonMode: true,
            think: false,
            logFeature: "syllabus_parse",
            signal: request.signal,
            messages: [
              {
                role: "system",
                content:
                  'Extract the official university syllabus into strict JSON: { "modules": [ { "name": "Module 1: Title", "topics": ["Topic 1", "Topic 2"] } ] }. Keep module numbering exact, split comma-separated topic lists into clear checklist topics, omit textbook/credit tables unless relevant.',
              },
              {
                role: "user",
                content: `Subject: ${subjectName}\n\nSyllabus Text:\n${sourceText.slice(0, 18000)}`,
              },
            ],
          });

          const parsed = extractJsonFromAi<{
            modules?: Array<{ name?: string; topics?: unknown[] }>;
          }>(content);

          if (Array.isArray(parsed.modules) && parsed.modules.length > 0) {
            const cleanModules: ParsedSyllabusModule[] = parsed.modules
              .map((m, idx) => ({
                name: String(m.name || `Module ${idx + 1}`).trim().slice(0, 180),
                topics: Array.isArray(m.topics)
                  ? m.topics
                      .map((t) => String(t).trim())
                      .filter((t) => t.length >= 2 && t.length <= 180)
                  : [],
              }))
              .filter((m) => m.name && m.topics.length > 0);

            if (cleanModules.length > 0) {
              return NextResponse.json({
                modules: cleanModules,
                method: "ai",
                extractedChars: sourceText.length,
              });
            }
          }
        } catch (aiErr) {
          if (request.signal.aborted) {
            return NextResponse.json(
              { error: "Syllabus parsing stopped" },
              { status: 499 },
            );
          }
          void aiErr;
          // Fall through cleanly to deterministic parser
        }
      }
    }

    const modules = parseSyllabusDeterministically(sourceText);
    return NextResponse.json({
      modules,
      method: "structured",
      extractedChars: sourceText.length,
    });
  } catch (err) {
    console.error("POST /api/syllabus/parse error:", err);
    return NextResponse.json(
      { error: "Failed to parse syllabus" },
      { status: 500 },
    );
  }
}

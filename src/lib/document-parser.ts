import path from "path";
import JSZip from "jszip";
import { extractText } from "unpdf";
import { cleanExtractedDocumentText } from "./text-sanitize";

const MAX_EXTRACTED_CHARS = 150000;

function sanitizeExtractedText(text: string | null | undefined): string | null {
  if (!text) return null;
  const cleaned = cleanExtractedDocumentText(text);
  return cleaned || null;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
}

function stripXmlTags(xml: string): string {
  return decodeXmlEntities(xml.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

async function extractDocxText(buffer: Buffer): Promise<string | null> {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.files["word/document.xml"];
  if (!docFile) return null;
  const xml = await docFile.async("string");
  const paragraphs = xml.split(/<\/w:p>/g).map((p) => {
    const normalized = p
      .replace(/<w:tab[^>]*\/>/g, " ")
      .replace(/<w:br[^>]*\/>/g, "\n");
    const runs = normalized.match(/<w:t[^>]*>[\s\S]*?<\/w:t>|\n/g) || [];
    return runs
      .map((r) => (r === "\n" ? "\n" : decodeXmlEntities(r.replace(/<[^>]+>/g, ""))))
      .join("")
      .trim();
  });
  const joined = paragraphs.filter(Boolean).join("\n");
  return sanitizeExtractedText(joined.slice(0, MAX_EXTRACTED_CHARS));
}

async function extractOdtText(buffer: Buffer): Promise<string | null> {
  const zip = await JSZip.loadAsync(buffer);
  const contentFile = zip.files["content.xml"];
  if (!contentFile) return null;
  const xml = await contentFile.async("string");
  const blocks = xml.split(/<\/text:(?:p|h)>/g).map((block) => {
    const withSpaces = block
      .replace(/<text:tab[^>]*\/>/g, " ")
      .replace(/<text:line-break[^>]*\/>/g, "\n")
      .replace(/<text:s(?:\s+text:c="(\d+)")?[^>]*\/>/g, (_, count) =>
        " ".repeat(Math.min(8, Number(count || 1))),
      );
    return decodeXmlEntities(withSpaces.replace(/<[^>]+>/g, ""))
      .replace(/[ \t]+/g, " ")
      .trim();
  });
  const joined = blocks.filter(Boolean).join("\n");
  return sanitizeExtractedText(joined.slice(0, MAX_EXTRACTED_CHARS));
}

function extractRtfText(raw: string): string | null {
  const cleaned = raw
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[\s\S]*?\}/gi, " ")
    .replace(/\\par[d]?/gi, "\n")
    .replace(/\\line/gi, "\n")
    .replace(/\\tab/gi, " ")
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/\\u(-?\d+)\??/g, (_, code) => {
      const n = Number(code);
      return String.fromCharCode(n < 0 ? 65536 + n : n);
    })
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return sanitizeExtractedText(cleaned.slice(0, MAX_EXTRACTED_CHARS));
}

function extractHtmlText(raw: string): string | null {
  const cleaned = decodeXmlEntities(
    raw
      .replace(/<(?:script|style)[\s\S]*?<\/(?:script|style)>/gi, " ")
      .replace(/<\/(?:p|div|li|tr|h[1-6]|br\s*\/?)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return sanitizeExtractedText(cleaned.slice(0, MAX_EXTRACTED_CHARS));
}

export async function extractTextFromBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<string | null> {
  const ext = path.extname(fileName).toLowerCase();
  const lowerMime = (mimeType || "").toLowerCase();

  try {
    // Plain text formats
    if (
      [".txt", ".md", ".csv", ".json", ".c", ".cpp", ".py", ".ts", ".js"].includes(
        ext,
      ) ||
      lowerMime.startsWith("text/")
    ) {
      return sanitizeExtractedText(
        buffer.toString("utf-8").slice(0, MAX_EXTRACTED_CHARS),
      );
    }

    // PDF — extract per-page to preserve exact chronological page boundaries
    if (ext === ".pdf" || lowerMime.includes("pdf")) {
      const { text: pages } = await extractText(new Uint8Array(buffer), {
        mergePages: false,
      });
      const formattedPages = pages
        .map((pageText, idx) => {
          const clean = cleanExtractedDocumentText(pageText);
          return clean ? `[Page ${idx + 1}]\n${clean}` : "";
        })
        .filter(Boolean);
      return sanitizeExtractedText(
        formattedPages.join("\n\n").slice(0, MAX_EXTRACTED_CHARS),
      );
    }

    // PowerPoint (.pptx)
    if (ext === ".pptx" || lowerMime.includes("presentationml")) {
      const zip = await JSZip.loadAsync(buffer);
      const slideFiles = Object.keys(zip.files)
        .filter((f) => /^ppt\/slides\/slide\d+\.xml$/i.test(f))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

      const slides: string[] = [];
      for (let i = 0; i < slideFiles.length; i++) {
        const slidePath = slideFiles[i];
        const xml = await zip.files[slidePath].async("string");
        const matches = xml.match(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g) || [];
        const slideText = matches
          .map((m) => stripXmlTags(m))
          .filter(Boolean)
          .join(" ");
        if (slideText) {
          slides.push(`[Slide ${i + 1}]\n${slideText}`);
        }
      }
      return sanitizeExtractedText(
        slides.join("\n\n").slice(0, MAX_EXTRACTED_CHARS),
      );
    }

    // Word (.docx)
    if (ext === ".docx" || lowerMime.includes("wordprocessingml")) {
      return await extractDocxText(buffer);
    }

    // OpenDocument Text (.odt)
    if (ext === ".odt" || lowerMime.includes("opendocument.text")) {
      return await extractOdtText(buffer);
    }

    // Rich Text Format (.rtf)
    if (ext === ".rtf" || lowerMime.includes("rtf")) {
      return extractRtfText(buffer.toString("utf-8"));
    }

    // Legacy .doc: handle disguised ZIP (.docx), RTF, or HTML exports cleanly
    if (ext === ".doc" || lowerMime === "application/msword") {
      const header = buffer.subarray(0, 64).toString("utf-8").trimStart();
      if (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
        return await extractDocxText(buffer);
      }
      if (header.startsWith("{\\rtf")) {
        return extractRtfText(buffer.toString("utf-8"));
      }
      if (/^<!doctype|^<html/i.test(header)) {
        return extractHtmlText(buffer.toString("utf-8"));
      }
      return null;
    }

    return null;
  } catch (err) {
    console.error("Text extraction failed for", fileName, err);
    return null;
  }
}

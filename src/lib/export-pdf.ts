"use client";

export interface PdfStudentMeta {
  name?: string | null;
  institution?: string | null;
  program?: string | null;
  branch?: string | null;
  year?: string | null;
  semester?: string | null;
  section?: string | null;
  rollNo?: string | null;
  usn?: string | null;
}

export interface ExportConversationTurn {
  role: "user" | "assistant";
  content: string;
  metaLabel?: string | null;
  renderedHtml?: string | null;
}

export interface ExportConversationPdfOptions {
  title: string;
  subtitle?: string | null;
  subjectName?: string | null;
  categoryLabel?: string | null;
  turns: ExportConversationTurn[];
  student?: PdfStudentMeta | null;
  includeStudentHeader?: boolean;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function collectKatexStyles(): string {
  const chunks: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const href = sheet.href || "";
      const rules = Array.from(sheet.cssRules || []);
      const hasKatex =
        href.includes("katex") ||
        rules.some((r) => r.cssText.includes(".katex"));
      if (hasKatex) {
        chunks.push(rules.map((r) => r.cssText).join("\n"));
      }
    } catch {
      // Skip cross-origin sheets if any
      if (sheet.href) {
        chunks.push(`@import url("${sheet.href}");`);
      }
    }
  }
  return chunks.join("\n");
}

export interface ExportPdfOptions {
  title: string;
  subtitle?: string | null;
  subjectName?: string | null;
  categoryLabel?: string | null;
  dueDateLabel?: string | null;
  contentElement: HTMLElement | null;
  student?: PdfStudentMeta | null;
  includeStudentHeader?: boolean;
}

function buildPrintableHtml(options: {
  title: string;
  subtitle?: string | null;
  subjectName?: string | null;
  categoryLabel?: string | null;
  dueDateLabel?: string | null;
  bodyHtml: string;
  student?: PdfStudentMeta | null;
  includeStudentHeader?: boolean;
}): string {
  const katexCss = collectKatexStyles();

  const s = options.student;
  const showStudent = options.includeStudentHeader !== false && s;

  const studentItems: Array<{ label: string; value: string }> = [];
  if (showStudent && s) {
    if (s.name) studentItems.push({ label: "Student", value: s.name });
    if (s.usn) studentItems.push({ label: "USN / ID", value: s.usn });
    if (s.rollNo) studentItems.push({ label: "Roll No", value: s.rollNo });
    if (s.section) studentItems.push({ label: "Section", value: s.section });
    const acad = [
      s.program,
      s.branch,
      s.semester ? `Sem ${s.semester}` : null,
      s.year ? `${s.year} Year` : null,
    ]
      .filter(Boolean)
      .join(" • ");
    if (acad) studentItems.push({ label: "Course", value: acad });
    if (s.institution) {
      studentItems.push({ label: "Institution", value: s.institution });
    }
  }

  const metaLineParts = [
    options.subjectName,
    options.categoryLabel,
    options.dueDateLabel ? `Due: ${options.dueDateLabel}` : null,
  ].filter(Boolean) as string[];

  const studentBlockHtml =
    studentItems.length > 0
      ? `<div class="student-box">
          ${studentItems
            .map(
              (item) =>
                `<div class="student-field"><span class="field-label">${escapeHtml(item.label)}:</span> <span class="field-val">${escapeHtml(item.value)}</span></div>`,
            )
            .join("")}
        </div>`
      : "";

  const generatedAt = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date());

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(options.title)}</title>
  <style>
    ${katexCss}

    @page {
      size: A4;
      margin: 16mm 16mm 18mm 16mm;
    }

    * {
      box-sizing: border-box;
    }

    body {
      font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
      color: #111827;
      background: #ffffff;
      font-size: 11pt;
      line-height: 1.55;
      margin: 0;
      padding: 0;
    }

    .doc-header {
      border-bottom: 2px solid #4c1d95;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }

    .doc-kicker {
      font-size: 8.5pt;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #5b21b6;
      margin-bottom: 4px;
    }

    .doc-title {
      font-size: 17pt;
      font-weight: 700;
      color: #0f172a;
      margin: 0 0 4px 0;
      line-height: 1.25;
    }

    .doc-subtitle {
      font-size: 9.5pt;
      color: #4b5563;
      margin: 0;
    }

    .student-box {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px 18px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-left: 4px solid #6d28d9;
      border-radius: 6px;
      padding: 10px 14px;
      margin-bottom: 18px;
      font-size: 9.5pt;
    }

    .student-field {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }

    .field-label {
      font-weight: 600;
      color: #475569;
    }

    .field-val {
      color: #0f172a;
      font-weight: 500;
    }

    .doc-body {
      color: #111827 !important;
      font-size: 10.5pt;
      line-height: 1.6;
    }

    .chat-turn {
      margin-bottom: 16px;
      padding-bottom: 14px;
      border-bottom: 1px solid #e2e8f0;
    }

    .chat-turn:last-child {
      border-bottom: none;
      margin-bottom: 0;
    }

    .chat-turn-user {
      background: #f5f3ff;
      border: 1px solid #ddd6fe;
      border-left: 4px solid #6d28d9;
      border-radius: 6px;
      padding: 10px 14px;
      page-break-inside: avoid;
    }

    .chat-turn-role {
      font-size: 8.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #5b21b6;
      margin-bottom: 4px;
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }

    .chat-turn-meta {
      font-weight: 500;
      text-transform: none;
      letter-spacing: 0;
      color: #64748b;
    }

    .chat-turn-user-text {
      margin: 0;
      white-space: pre-wrap;
      color: #0f172a !important;
      font-weight: 500;
    }

    .doc-body h1 {
      font-size: 14.5pt;
      font-weight: 700;
      color: #0f172a !important;
      margin: 18px 0 8px 0;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
      page-break-after: avoid;
    }

    .doc-body h2 {
      font-size: 12.5pt;
      font-weight: 700;
      color: #4c1d95 !important;
      margin: 15px 0 6px 0;
      page-break-after: avoid;
    }

    .doc-body h3 {
      font-size: 11pt;
      font-weight: 700;
      color: #1e293b !important;
      margin: 12px 0 4px 0;
      page-break-after: avoid;
    }

    .doc-body p {
      margin: 6px 0;
      color: #1f2937 !important;
    }

    .doc-body strong {
      color: #0f172a !important;
      font-weight: 700;
    }

    .doc-body ul, .doc-body ol {
      margin: 6px 0 10px 0;
      padding-left: 20px;
    }

    .doc-body li {
      margin: 3px 0;
      color: #1f2937 !important;
    }

    .doc-body blockquote {
      border-left: 3px solid #7c3aed;
      margin: 10px 0;
      padding: 6px 12px;
      background: #f5f3ff;
      color: #334155 !important;
      font-style: italic;
    }

    .doc-body code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 9pt;
      background: #f1f5f9 !important;
      color: #4c1d95 !important;
      padding: 1px 4px;
      border-radius: 3px;
    }

    .doc-body pre {
      background: #f8fafc !important;
      border: 1px solid #cbd5e1 !important;
      border-radius: 6px;
      padding: 10px 12px;
      overflow-x: auto;
      white-space: pre-wrap;
      word-break: break-word;
      margin: 10px 0;
      page-break-inside: avoid;
    }

    .doc-body pre code {
      background: transparent !important;
      color: #0f172a !important;
      padding: 0;
      font-size: 8.8pt;
    }

    .doc-body table {
      width: 100%;
      border-collapse: collapse;
      margin: 12px 0;
      font-size: 9.5pt;
      page-break-inside: avoid;
    }

    .doc-body th {
      background: #ede9fe !important;
      color: #3b0764 !important;
      border: 1px solid #cbd5e1 !important;
      padding: 6px 8px;
      text-align: left;
      font-weight: 700;
    }

    .doc-body td {
      border: 1px solid #cbd5e1 !important;
      padding: 6px 8px;
      color: #111827 !important;
    }

    .doc-body hr {
      border: none;
      border-top: 1px solid #cbd5e1;
      margin: 14px 0;
    }

    .doc-body a {
      color: #5b21b6 !important;
      text-decoration: underline;
    }

    .katex, .katex * {
      color: #0f172a !important;
    }

    .katex-display {
      margin: 10px 0;
      page-break-inside: avoid;
      overflow-x: auto;
    }

    .doc-footer {
      margin-top: 22px;
      padding-top: 8px;
      border-top: 1px solid #e2e8f0;
      font-size: 8pt;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
  </style>
</head>
<body>
  <header class="doc-header">
    ${metaLineParts.length > 0 ? `<div class="doc-kicker">${escapeHtml(metaLineParts.join(" • "))}</div>` : ""}
    <h1 class="doc-title">${escapeHtml(options.title)}</h1>
    ${options.subtitle ? `<p class="doc-subtitle">${escapeHtml(options.subtitle)}</p>` : ""}
  </header>
  ${studentBlockHtml}
  <main class="doc-body">
    ${options.bodyHtml}
  </main>
  <footer class="doc-footer">
    <span>Generated via StudySync</span>
    <span>${escapeHtml(generatedAt)}</span>
  </footer>
</body>
</html>`;
}

function printHtmlInIframe(html: string): boolean {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        iframe.remove();
      }, 1000);
    }
  };

  setTimeout(triggerPrint, 250);
  return true;
}

export function exportElementAsPdf(options: ExportPdfOptions): boolean {
  if (!options.contentElement) return false;
  const html = buildPrintableHtml({
    ...options,
    bodyHtml: options.contentElement.innerHTML,
  });
  return printHtmlInIframe(html);
}

export function exportConversationAsPdf(
  options: ExportConversationPdfOptions,
): boolean {
  if (!options.turns || options.turns.length === 0) return false;

  const bodyHtml = options.turns
    .map((turn) => {
      if (turn.role === "user") {
        return `<section class="chat-turn chat-turn-user">
          <div class="chat-turn-role">
            <span>Student</span>
            ${turn.metaLabel ? `<span class="chat-turn-meta">${escapeHtml(turn.metaLabel)}</span>` : ""}
          </div>
          <p class="chat-turn-user-text">${escapeHtml(turn.content)}</p>
        </section>`;
      }

      const contentHtml =
        turn.renderedHtml && turn.renderedHtml.trim()
          ? turn.renderedHtml
          : `<p>${escapeHtml(turn.content).replace(/\n/g, "<br/>")}</p>`;

      return `<section class="chat-turn">
        <div class="chat-turn-role">
          <span>AI Tutor</span>
          ${turn.metaLabel ? `<span class="chat-turn-meta">${escapeHtml(turn.metaLabel)}</span>` : ""}
        </div>
        <div>${contentHtml}</div>
      </section>`;
    })
    .join("");

  const html = buildPrintableHtml({
    title: options.title,
    subtitle: options.subtitle,
    subjectName: options.subjectName,
    categoryLabel: options.categoryLabel,
    bodyHtml,
    student: options.student,
    includeStudentHeader: options.includeStudentHeader,
  });

  return printHtmlInIframe(html);
}

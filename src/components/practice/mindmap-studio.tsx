"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileJson,
  FileText,
  GitBranch,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  Minus,
  Network,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  Workflow,
  X,
  ZoomIn,
  ZoomOut,
  HelpCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SegmentedControl } from "@/components/ui/studio-controls";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { useAiStatus } from "@/hooks/use-ai-status";
import { useElapsedSeconds } from "@/hooks/use-elapsed-timer";
import { LocalLlmRelayError } from "@/lib/local-llm-relay";
import { safeReadJsonResponse } from "@/lib/sse-client";
import { postWithStreamOrRelay } from "@/lib/stream-or-relay-client";
import { cn, formatDate } from "@/lib/utils";
import {
  exportMindmapToMermaid,
  type MindmapDepthPreset,
  type MindmapEdge,
  type MindmapGraph,
  type MindmapImportance,
  type MindmapLayoutMode,
  type MindmapNode,
  type MindmapNodeQuiz,
  type MindmapSourceMode,
  type SavedMindmap,
} from "@/lib/mindmap";

interface SubjectTopic {
  id: string;
  name: string;
  isCompleted: boolean;
}

interface SubjectModule {
  id: string;
  name: string;
  topics: SubjectTopic[];
}

interface SubjectOption {
  id: string;
  name: string;
  code: string | null;
  color: string;
  modules: SubjectModule[];
}

interface NoteOption {
  id: string;
  title: string;
  fileName: string;
  fileType: string;
  subjectId: string | null;
  subject?: { id: string; name: string; code: string | null; color: string } | null;
}

interface NodePosition {
  x: number;
  y: number;
  depth: number;
  width: number;
  height: number;
}

const SAMPLE_GRAPH: MindmapGraph = {
  title: "Eigenvalues & Diagonalization",
  subtitle: "Linear Algebra core framework — spectral theory, characteristic equations & pitfalls",
  rootId: "root",
  nodes: [
    {
      id: "root",
      label: "Eigenvalues & Diagonalization",
      summary:
        "An **eigenvector** $v \\neq 0$ of a square matrix $A$ scales without changing direction under $A$: $Av = \\lambda v$. Diagonalization expresses $A = PDP^{-1}$, turning matrix powers and differential systems into simple scalar operations.",
      formula: "$$Av = \\lambda v \\iff (A - \\lambda I)v = 0$$",
      examTip:
        "Zero vector $v = 0$ is NEVER an eigenvector, even though $\\lambda = 0$ IS a valid eigenvalue (meaning $A$ is singular).",
      importance: "core",
      parentId: null,
    },
    {
      id: "char-eq",
      label: "Characteristic Equation",
      summary:
        "Eigenvalues are roots of the characteristic polynomial $p(\\lambda) = \\det(A - \\lambda I) = 0$. For an $n \\times n$ matrix, $p(\\lambda)$ has degree $n$.",
      formula: "$$p(\\lambda) = \\det(A - \\lambda I) = 0$$",
      examTip:
        "For $2\\times 2$ matrices, use the fast shortcut: $\\lambda^2 - \\operatorname{tr}(A)\\lambda + \\det(A) = 0$ to avoid sign errors.",
      importance: "core",
      parentId: "root",
    },
    {
      id: "trace-det",
      label: "Trace & Determinant Invariants",
      summary:
        "The sum of all eigenvalues (counted with algebraic multiplicity) equals $\\operatorname{tr}(A)$, and their product equals $\\det(A)$.",
      formula: "$$\\sum_{i=1}^n \\lambda_i = \\operatorname{tr}(A), \\quad \\prod_{i=1}^n \\lambda_i = \\det(A)$$",
      examTip:
        "Always double-check computed eigenvalues in exams using $\\sum \\lambda_i = \\operatorname{tr}(A)$ before finding eigenvectors!",
      importance: "detail",
      parentId: "char-eq",
    },
    {
      id: "eigenspace",
      label: "Eigenspaces & Null Space",
      summary:
        "For each eigenvalue $\\lambda$, the eigenspace $E_\\lambda = \\ker(A - \\lambda I)$ is the subspace of all eigenvectors for $\\lambda$ plus $0$. Found via RREF of $(A - \\lambda I)$.",
      formula: "$$E_\\lambda = \\operatorname{Null}(A - \\lambda I)$$",
      importance: "supporting",
      parentId: "root",
    },
    {
      id: "multiplicities",
      label: "Algebraic vs Geometric Multiplicity",
      summary:
        "**Algebraic multiplicity** ($\\text{AM}$) is the root multiplicity in $p(\\lambda)$; **geometric multiplicity** ($\\text{GM}$) is $\\dim E_\\lambda = n - \\operatorname{rank}(A - \\lambda I)$. Always $1 \\le \\text{GM} \\le \\text{AM}$.",
      formula: "$$1 \\le \\dim\\ker(A - \\lambda I) \\le \\text{AM}(\\lambda)$$",
      examTip:
        "Repeated eigenvalues do NOT automatically fail diagonalizability — check whether $\\text{GM} = \\text{AM}$ for every repeated root.",
      importance: "detail",
      parentId: "eigenspace",
    },
    {
      id: "diag",
      label: "Matrix Diagonalization",
      summary:
        "$A$ is diagonalizable iff it has $n$ linearly independent eigenvectors, forming columns of $P$. Then $A = PDP^{-1}$ and $A^k = PD^k P^{-1}$.",
      formula: "$$A = P D P^{-1} \\implies A^k = P D^k P^{-1}$$",
      codeSnippet: `import numpy as np
vals, vecs = np.linalg.eig(A)
# Reconstruct A = P @ diag(vals) @ inv(P)
A_rec = vecs @ np.diag(vals) @ np.linalg.inv(vecs)`,
      importance: "core",
      parentId: "root",
    },
    {
      id: "symmetric",
      label: "Symmetric & Orthogonal Theorem",
      summary:
        "Every real symmetric matrix ($A = A^T$) has real eigenvalues, orthogonal eigenvectors for distinct $\\lambda$, and is **orthogonally diagonalizable**: $A = Q D Q^T$.",
      formula: "$$A = A^T \\implies A = Q \\Lambda Q^T, \\quad Q^{-1} = Q^T$$",
      examTip:
        "Remember to normalize eigenvectors to unit length when forming $Q$, otherwise $Q^T \\neq Q^{-1}$.",
      importance: "supporting",
      parentId: "diag",
    },
    {
      id: "cayley",
      label: "Cayley-Hamilton Theorem",
      summary:
        "Every square matrix satisfies its own characteristic equation: $p(A) = 0$. Useful to compute $A^{-1}$ and higher powers $A^k$ without finding eigenvectors.",
      formula: "$$p(\\lambda) = \\lambda^2 - c_1\\lambda + c_0 \\implies A^2 - c_1 A + c_0 I = 0$$",
      importance: "supporting",
      parentId: "char-eq",
    },
  ],
  edges: [
    {
      id: "e1",
      source: "multiplicities",
      target: "diag",
      label: "GM = AM required",
      kind: "prerequisite",
    },
    {
      id: "e2",
      source: "trace-det",
      target: "cayley",
      label: "coeffs match",
      kind: "cross-link",
    },
    {
      id: "e3",
      source: "symmetric",
      target: "multiplicities",
      label: "guarantees GM = AM",
      kind: "contrast",
    },
  ],
};

function getNodeDimensions(node: MindmapNode, isRoot: boolean): { width: number; height: number } {
  if (isRoot) return { width: 226, height: 78 };
  if (node.importance === "core") return { width: 204, height: 68 };
  if (node.importance === "supporting") return { width: 190, height: 62 };
  return { width: 174, height: 54 };
}

function computeMindmapLayout(
  graph: MindmapGraph,
  mode: MindmapLayoutMode,
  collapsedIds: Set<string>,
): {
  positions: Map<string, NodePosition>;
  visibleIds: Set<string>;
  hiddenDescendants: Map<string, number>;
  childrenMap: Map<string, MindmapNode[]>;
} {
  const allChildren = new Map<string, MindmapNode[]>();
  for (const n of graph.nodes) {
    if (n.parentId && n.id !== graph.rootId) {
      const arr = allChildren.get(n.parentId) || [];
      arr.push(n);
      allChildren.set(n.parentId, arr);
    }
  }

  // Count total descendants per node for collapsed badges
  const totalDescMap = new Map<string, number>();
  const countDesc = (id: string, visiting = new Set<string>()): number => {
    if (totalDescMap.has(id)) return totalDescMap.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let total = 0;
    for (const ch of allChildren.get(id) || []) {
      total += 1 + countDesc(ch.id, visiting);
    }
    totalDescMap.set(id, total);
    return total;
  };
  for (const n of graph.nodes) countDesc(n.id);

  const visibleIds = new Set<string>();
  const visibleChildren = new Map<string, MindmapNode[]>();
  const hiddenDescendants = new Map<string, number>();

  const walkVisible = (id: string) => {
    visibleIds.add(id);
    const children = allChildren.get(id) || [];
    if (collapsedIds.has(id)) {
      visibleChildren.set(id, []);
      const hidden = totalDescMap.get(id) || 0;
      if (hidden > 0) hiddenDescendants.set(id, hidden);
      return;
    }
    visibleChildren.set(id, children);
    for (const ch of children) {
      if (!visibleIds.has(ch.id)) {
        walkVisible(ch.id);
      }
    }
  };
  walkVisible(graph.rootId);

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const positions = new Map<string, NodePosition>();

  const leafWeightMap = new Map<string, number>();
  const computeWeight = (id: string): number => {
    const ch = visibleChildren.get(id) || [];
    if (ch.length === 0) {
      leafWeightMap.set(id, 1);
      return 1;
    }
    const w = ch.reduce((acc, c) => acc + computeWeight(c.id), 0);
    leafWeightMap.set(id, w);
    return w;
  };
  computeWeight(graph.rootId);

  if (mode === "radial") {
    const rootNode = nodeMap.get(graph.rootId);
    const rootDims = rootNode
      ? getNodeDimensions(rootNode, true)
      : { width: 226, height: 78 };
    positions.set(graph.rootId, { x: 0, y: 0, depth: 0, ...rootDims });

    const rootChildren = visibleChildren.get(graph.rootId) || [];
    const totalLeaves = Math.max(1, leafWeightMap.get(graph.rootId) || 1);
    const r1 = Math.max(255, Math.min(370, 195 + rootChildren.length * 24));
    const r2 = r1 + Math.max(225, Math.min(300, 175 + totalLeaves * 6));

    const placeRadial = (
      parentId: string,
      startAngle: number,
      endAngle: number,
      depth: number,
    ) => {
      const children = visibleChildren.get(parentId) || [];
      if (children.length === 0) return;

      const parentWeight = Math.max(
        1,
        children.reduce((acc, c) => acc + (leafWeightMap.get(c.id) || 1), 0),
      );
      const radius =
        depth === 1 ? r1 : depth === 2 ? r2 : r2 + (depth - 2) * 215;

      let cursor = startAngle;
      for (const child of children) {
        const w = leafWeightMap.get(child.id) || 1;
        const span = ((endAngle - startAngle) * w) / parentWeight;
        const midAngle = cursor + span / 2;
        const dims = getNodeDimensions(child, false);

        positions.set(child.id, {
          x: Math.cos(midAngle) * radius,
          y: Math.sin(midAngle) * radius,
          depth,
          ...dims,
        });

        placeRadial(child.id, cursor, cursor + span, depth + 1);
        cursor += span;
      }
    };

    placeRadial(graph.rootId, -Math.PI / 2, (3 * Math.PI) / 2, 1);
  } else if (mode === "tree") {
    const H_GAP = 34;
    const LEVEL_H = 162;
    const subtreeWidth = new Map<string, number>();

    const measureW = (id: string): number => {
      const node = nodeMap.get(id);
      const dims = getNodeDimensions(node!, id === graph.rootId);
      const ch = visibleChildren.get(id) || [];
      if (ch.length === 0) {
        subtreeWidth.set(id, dims.width);
        return dims.width;
      }
      const chSum =
        ch.reduce((acc, c) => acc + measureW(c.id), 0) +
        (ch.length - 1) * H_GAP;
      const w = Math.max(dims.width, chSum);
      subtreeWidth.set(id, w);
      return w;
    };
    const totalW = measureW(graph.rootId);

    const placeTree = (id: string, leftX: number, depth: number) => {
      const node = nodeMap.get(id);
      if (!node) return;
      const dims = getNodeDimensions(node, id === graph.rootId);
      const w = subtreeWidth.get(id) || dims.width;
      const ch = visibleChildren.get(id) || [];

      const centerX = leftX + w / 2 - totalW / 2;
      const centerY = depth * LEVEL_H;
      positions.set(id, { x: centerX, y: centerY, depth, ...dims });

      if (ch.length > 0) {
        const chTotal =
          ch.reduce((acc, c) => acc + (subtreeWidth.get(c.id) || 190), 0) +
          (ch.length - 1) * H_GAP;
        let childLeft = leftX + (w - chTotal) / 2;
        for (const c of ch) {
          const cw = subtreeWidth.get(c.id) || 190;
          placeTree(c.id, childLeft, depth + 1);
          childLeft += cw + H_GAP;
        }
      }
    };
    placeTree(graph.rootId, 0, 0);
  } else {
    // Concept Flow: Left-to-Right layered flow
    const V_GAP = 26;
    const LEVEL_W = 285;
    const subtreeHeight = new Map<string, number>();

    const measureH = (id: string): number => {
      const node = nodeMap.get(id);
      const dims = getNodeDimensions(node!, id === graph.rootId);
      const ch = visibleChildren.get(id) || [];
      if (ch.length === 0) {
        subtreeHeight.set(id, dims.height);
        return dims.height;
      }
      const chSum =
        ch.reduce((acc, c) => acc + measureH(c.id), 0) +
        (ch.length - 1) * V_GAP;
      const h = Math.max(dims.height, chSum);
      subtreeHeight.set(id, h);
      return h;
    };
    const totalH = measureH(graph.rootId);

    const placeFlow = (id: string, topY: number, depth: number) => {
      const node = nodeMap.get(id);
      if (!node) return;
      const dims = getNodeDimensions(node, id === graph.rootId);
      const h = subtreeHeight.get(id) || dims.height;
      const ch = visibleChildren.get(id) || [];

      const centerX = depth * LEVEL_W;
      const centerY = topY + h / 2 - totalH / 2;
      positions.set(id, { x: centerX, y: centerY, depth, ...dims });

      if (ch.length > 0) {
        const chTotal =
          ch.reduce((acc, c) => acc + (subtreeHeight.get(c.id) || 64), 0) +
          (ch.length - 1) * V_GAP;
        let childTop = topY + (h - chTotal) / 2;
        for (const c of ch) {
          const chH = subtreeHeight.get(c.id) || 64;
          placeFlow(c.id, childTop, depth + 1);
          childTop += chH + V_GAP;
        }
      }
    };
    placeFlow(graph.rootId, 0, 0);
  }

  return {
    positions,
    visibleIds,
    hiddenDescendants,
    childrenMap: allChildren,
  };
}

function buildHierarchyCurve(
  parent: NodePosition,
  child: NodePosition,
  mode: MindmapLayoutMode,
): string {
  if (mode === "tree") {
    const sy = parent.y + parent.height / 2;
    const ty = child.y - child.height / 2;
    const midY = (sy + ty) / 2;
    return `M ${parent.x} ${sy} C ${parent.x} ${midY}, ${child.x} ${midY}, ${child.x} ${ty}`;
  }
  if (mode === "flow") {
    const sx = parent.x + parent.width / 2;
    const tx = child.x - child.width / 2;
    const midX = (sx + tx) / 2;
    return `M ${sx} ${parent.y} C ${midX} ${parent.y}, ${midX} ${child.y}, ${tx} ${child.y}`;
  }
  // Radial smooth curve
  const dx = child.x - parent.x;
  const dy = child.y - parent.y;
  const c1x = parent.x + dx * 0.45;
  const c1y = parent.y + dy * 0.2;
  const c2x = parent.x + dx * 0.55;
  const c2y = parent.y + dy * 0.8;
  return `M ${parent.x} ${parent.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${child.x} ${child.y}`;
}

function buildCrossLinkCurve(
  src: NodePosition,
  tgt: NodePosition,
): { path: string; labelX: number; labelY: number } {
  const dx = tgt.x - src.x;
  const dy = tgt.y - src.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;
  const offset = Math.min(90, Math.max(36, dist * 0.18));
  const cx = (src.x + tgt.x) / 2 + nx * offset;
  const cy = (src.y + tgt.y) / 2 + ny * offset;
  const labelX = 0.25 * src.x + 0.5 * cx + 0.25 * tgt.x;
  const labelY = 0.25 * src.y + 0.5 * cy + 0.25 * tgt.y;
  return {
    path: `M ${src.x} ${src.y} Q ${cx} ${cy}, ${tgt.x} ${tgt.y}`,
    labelX,
    labelY,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapLabelLines(label: string, maxChars = 22): string[] {
  const words = label.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

function buildStandaloneSvg(
  graph: MindmapGraph,
  positions: Map<string, NodePosition>,
  visibleIds: Set<string>,
  mode: MindmapLayoutMode,
  showCrossLinks: boolean,
): string {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const [id, pos] of positions.entries()) {
    if (!visibleIds.has(id)) continue;
    minX = Math.min(minX, pos.x - pos.width / 2);
    maxX = Math.max(maxX, pos.x + pos.width / 2);
    minY = Math.min(minY, pos.y - pos.height / 2);
    maxY = Math.max(maxY, pos.y + pos.height / 2);
  }

  if (!Number.isFinite(minX)) {
    minX = -400;
    minY = -300;
    maxX = 400;
    maxY = 300;
  }

  const pad = 72;
  const vbX = Math.round(minX - pad);
  const vbY = Math.round(minY - pad - 28);
  const vbW = Math.round(maxX - minX + pad * 2);
  const vbH = Math.round(maxY - minY + pad * 2 + 28);

  const edgeParts: string[] = [];
  for (const n of graph.nodes) {
    if (!visibleIds.has(n.id) || !n.parentId || !visibleIds.has(n.parentId)) continue;
    const pPos = positions.get(n.parentId);
    const cPos = positions.get(n.id);
    if (!pPos || !cPos) continue;
    const d = buildHierarchyCurve(pPos, cPos, mode);
    edgeParts.push(
      `<path d="${d}" fill="none" stroke="rgba(148,163,184,0.42)" stroke-width="2" />`,
    );
  }

  if (showCrossLinks) {
    for (const e of graph.edges) {
      if (e.kind === "hierarchy") continue;
      if (!visibleIds.has(e.source) || !visibleIds.has(e.target)) continue;
      const sPos = positions.get(e.source);
      const tPos = positions.get(e.target);
      if (!sPos || !tPos) continue;
      const { path, labelX, labelY } = buildCrossLinkCurve(sPos, tPos);
      const stroke =
        e.kind === "prerequisite"
          ? "#fbbf24"
          : e.kind === "contrast"
            ? "#fb7185"
            : "#818cf8";
      edgeParts.push(
        `<path d="${path}" fill="none" stroke="${stroke}" stroke-opacity="0.7" stroke-width="1.6" stroke-dasharray="6 4" marker-end="url(#arrow)" />`,
      );
      if (e.label) {
        edgeParts.push(
          `<rect x="${labelX - 46}" y="${labelY - 10}" width="92" height="20" rx="6" fill="#0b0d17" stroke="${stroke}" stroke-opacity="0.5" />` +
            `<text x="${labelX}" y="${labelY + 3.5}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" fill="#e2e8f0">${escapeXml(e.label.slice(0, 20))}</text>`,
        );
      }
    }
  }

  const nodeParts: string[] = [];
  for (const n of graph.nodes) {
    if (!visibleIds.has(n.id)) continue;
    const pos = positions.get(n.id);
    if (!pos) continue;
    const isRoot = n.id === graph.rootId;
    const fill = isRoot
      ? "#0e2938"
      : n.importance === "core"
        ? "#101b2d"
        : n.importance === "supporting"
          ? "#111424"
          : "#0b0d17";
    const stroke = isRoot
      ? "#22d3ee"
      : n.importance === "core"
        ? "#38bdf8"
        : n.importance === "supporting"
          ? "#818cf8"
          : "#475569";

    const x = pos.x - pos.width / 2;
    const y = pos.y - pos.height / 2;
    const lines = wrapLabelLines(n.label, isRoot ? 24 : 21);
    const startTextY = pos.y - ((lines.length - 1) * 15) / 2 + 4;
    const tspans = lines
      .map(
        (ln, i) =>
          `<tspan x="${pos.x}" y="${startTextY + i * 15}">${escapeXml(ln)}</tspan>`,
      )
      .join("");

    nodeParts.push(
      `<g>` +
        `<rect x="${x}" y="${y}" width="${pos.width}" height="${pos.height}" rx="14" fill="${fill}" stroke="${stroke}" stroke-width="${isRoot ? 2 : 1.4}" />` +
        `<text text-anchor="middle" font-family="system-ui, sans-serif" font-size="${isRoot ? 13 : 12}" font-weight="${isRoot || n.importance === "core" ? 700 : 600}" fill="#f4f6fb">${tspans}</text>` +
        `</g>`,
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${vbW}" height="${vbH}">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#818cf8" />
    </marker>
  </defs>
  <rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="#05050a" />
  <text x="${vbX + 24}" y="${vbY + 30}" font-family="system-ui, sans-serif" font-size="16" font-weight="700" fill="#f4f6fb">${escapeXml(graph.title)}</text>
  ${edgeParts.join("\n  ")}
  ${nodeParts.join("\n  ")}
</svg>`;
}

const IMPORTANCE_STYLES: Record<
  MindmapImportance,
  {
    badge: string;
    label: string;
    card: string;
    dot: string;
  }
> = {
  core: {
    badge: "border-primary/40 bg-primary/15 text-accent",
    label: "Core Concept",
    card: "border-primary/55 bg-card/95 shadow-[0_0_26px_-10px_var(--ss-glow)]",
    dot: "bg-primary",
  },
  supporting: {
    badge: "border-secondary/40 bg-secondary/15 text-secondary",
    label: "Supporting",
    card: "border-secondary/40 bg-card/90 shadow-[0_8px_22px_-12px_rgba(129,140,248,0.35)]",
    dot: "bg-secondary",
  },
  detail: {
    badge: "border-glass-border bg-white/[0.05] text-muted-foreground",
    label: "Detail",
    card: "border-glass-border bg-card/85 hover:border-primary/45",
    dot: "bg-muted-foreground",
  },
};

export function MindmapStudio() {
  const { aiEnabled, loaded: aiStatusLoaded } = useAiStatus();

  // Reference catalog data
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [notes, setNotes] = useState<NoteOption[]>([]);
  const [savedMindmaps, setSavedMindmaps] = useState<SavedMindmap[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);

  // Generator controls
  const [sourceMode, setSourceMode] = useState<MindmapSourceMode>("subject");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");
  const [selectedModuleId, setSelectedModuleId] = useState<string>("ALL");
  const [selectedTopicId, setSelectedTopicId] = useState<string>("ALL");
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [noteFilterSubject, setNoteFilterSubject] = useState<string>("ALL");
  const [noteSearch, setNoteSearch] = useState("");
  const [conceptPrompt, setConceptPrompt] = useState("");
  const [depth, setDepth] = useState<MindmapDepthPreset>("standard");

  // Active Mindmap & Canvas State
  const [activeMindmap, setActiveMindmap] = useState<SavedMindmap | null>(null);
  const [graph, setGraph] = useState<MindmapGraph | null>(null);
  const [layoutMode, setLayoutMode] = useState<MindmapLayoutMode>("radial");
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [showCrossLinks, setShowCrossLinks] = useState(true);
  const [generatorCollapsed, setGeneratorCollapsed] = useState(false);

  // Canvas Pan & Zoom
  const viewportRef = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(0.95);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  // Search inside graph
  const [graphSearch, setGraphSearch] = useState("");
  const [searchCursor, setSearchCursor] = useState(0);

  // AI Request states
  const genAbortRef = useRef<AbortController | null>(null);
  const [generating, setGenerating] = useState(false);
  const genElapsed = useElapsedSeconds(generating);
  const [expandingNodeId, setExpandingNodeId] = useState<string | null>(null);
  const [expandFocus, setExpandFocus] = useState("");

  // Inspector Quiz state
  const [inspectorTab, setInspectorTab] = useState<"details" | "quiz">("details");
  const [quizLoading, setQuizLoading] = useState(false);
  const [nodeQuiz, setNodeQuiz] = useState<MindmapNodeQuiz | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});

  // History & Mermaid Modal states
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");
  const [mermaidOpen, setMermaidOpen] = useState(false);
  const [mermaidStyle, setMermaidStyle] = useState<"flowchart" | "mindmap">("flowchart");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Load initial subjects, notes, and saved mindmaps
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [subRes, noteRes, mmRes] = await Promise.all([
          fetch("/api/subjects"),
          fetch("/api/notes"),
          fetch("/api/ai/mindmap"),
        ]);
        const [subJson, noteJson, mmJson] = await Promise.all([
          subRes.ok
            ? safeReadJsonResponse<{ subjects?: SubjectOption[] }>(subRes).catch(() => ({
                subjects: [],
              }))
            : { subjects: [] },
          noteRes.ok
            ? safeReadJsonResponse<{ notes?: NoteOption[] }>(noteRes).catch(() => ({
                notes: [],
              }))
            : { notes: [] },
          mmRes.ok
            ? safeReadJsonResponse<{ mindmaps?: SavedMindmap[] }>(mmRes).catch(() => ({
                mindmaps: [],
              }))
            : { mindmaps: [] },
        ]);

        if (!active) return;

        const loadedSubjects: SubjectOption[] = subJson.subjects || [];
        const loadedNotes: NoteOption[] = noteJson.notes || [];
        const loadedMaps: SavedMindmap[] = mmJson.mindmaps || [];

        setSubjects(loadedSubjects);
        setNotes(loadedNotes);
        setSavedMindmaps(loadedMaps);

        if (loadedSubjects.length > 0) {
          setSelectedSubjectId((prev) => prev || loadedSubjects[0].id);
        }

        if (loadedMaps.length > 0) {
          const latest = loadedMaps[0];
          setActiveMindmap(latest);
          setGraph(latest.graph);
          setLayoutMode(latest.layout || "radial");
          setSelectedNodeId(latest.graph.rootId);
        }
      } catch {
        if (active) toast.error("Failed to load Mindmap Studio data");
      } finally {
        if (active) setCatalogLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  // Derived selectors
  const activeSubject = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) || null,
    [subjects, selectedSubjectId],
  );

  const activeModule = useMemo(
    () =>
      activeSubject?.modules.find((m) => m.id === selectedModuleId) || null,
    [activeSubject, selectedModuleId],
  );

  const filteredNotes = useMemo(() => {
    const q = noteSearch.trim().toLowerCase();
    return notes.filter((n) => {
      if (noteFilterSubject !== "ALL" && n.subjectId !== noteFilterSubject) {
        return false;
      }
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.fileName.toLowerCase().includes(q)
      );
    });
  }, [notes, noteFilterSubject, noteSearch]);

  // Compute node positions for the active graph
  const layoutData = useMemo(() => {
    if (!graph) return null;
    return computeMindmapLayout(graph, layoutMode, collapsedIds);
  }, [graph, layoutMode, collapsedIds]);

  const fitToView = useCallback(
    (customPositions?: Map<string, NodePosition>, customVisible?: Set<string>) => {
      const container = viewportRef.current;
      const posMap = customPositions || layoutData?.positions;
      const visSet = customVisible || layoutData?.visibleIds;
      if (!container || !posMap || !visSet) return;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const [id, pos] of posMap.entries()) {
        if (!visSet.has(id)) continue;
        minX = Math.min(minX, pos.x - pos.width / 2);
        maxX = Math.max(maxX, pos.x + pos.width / 2);
        minY = Math.min(minY, pos.y - pos.height / 2);
        maxY = Math.max(maxY, pos.y + pos.height / 2);
      }
      if (!Number.isFinite(minX)) return;

      const rect = container.getBoundingClientRect();
      const pad = 70;
      const graphW = Math.max(240, maxX - minX + pad * 2);
      const graphH = Math.max(200, maxY - minY + pad * 2);
      const nextZoom = Math.max(
        0.28,
        Math.min(1.15, Math.min(rect.width / graphW, rect.height / graphH)),
      );
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;

      setZoom(Number(nextZoom.toFixed(2)));
      setPan({
        x: -centerX * nextZoom,
        y: -centerY * nextZoom,
      });
    },
    [layoutData],
  );

  // Auto-fit when graph or layout changes
  useEffect(() => {
    if (!graph || !layoutData) return;
    const t = setTimeout(() => {
      fitToView(layoutData.positions, layoutData.visibleIds);
    }, 40);
    return () => clearTimeout(t);
  }, [graph?.rootId, graph?.nodes.length, layoutMode, fitToView, graph, layoutData]);

  // Smooth wheel zoom on canvas without scrolling page
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 1.09 : 0.92;
      setZoom((prev) => {
        const next = Math.max(0.24, Math.min(2.2, Number((prev * delta).toFixed(2))));
        return next;
      });
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [graph]);

  // Graph search matches
  const searchMatches = useMemo(() => {
    const q = graphSearch.trim().toLowerCase();
    if (!q || !graph) return [];
    return graph.nodes.filter((n) =>
      `${n.label} ${n.summary} ${n.formula || ""} ${n.codeSnippet || ""} ${n.examTip || ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [graph, graphSearch]);

  const searchMatchIds = useMemo(
    () => new Set(searchMatches.map((m) => m.id)),
    [searchMatches],
  );

  const centerOnNode = useCallback(
    (nodeId: string) => {
      if (!graph) return;
      // Ensure ancestors are expanded so target is visible
      const parentLookup = new Map(graph.nodes.map((n) => [n.id, n.parentId]));
      const nextCollapsed = new Set(collapsedIds);
      let curr = parentLookup.get(nodeId) ?? null;
      let changed = false;
      while (curr) {
        if (nextCollapsed.has(curr)) {
          nextCollapsed.delete(curr);
          changed = true;
        }
        curr = parentLookup.get(curr) ?? null;
      }
      if (changed) {
        setCollapsedIds(nextCollapsed);
      }

      const layout = changed
        ? computeMindmapLayout(graph, layoutMode, nextCollapsed)
        : layoutData;
      const pos = layout?.positions.get(nodeId);
      if (pos) {
        const targetZoom = Math.max(zoom, 0.95);
        setZoom(targetZoom);
        setPan({ x: -pos.x * targetZoom, y: -pos.y * targetZoom });
      }
      setSelectedNodeId(nodeId);
      setInspectorTab("details");
      setNodeQuiz(null);
      setQuizAnswers({});
    },
    [graph, collapsedIds, layoutMode, layoutData, zoom],
  );

  function stepSearchMatch(dir: 1 | -1) {
    if (searchMatches.length === 0) return;
    const nextIdx =
      (searchCursor + dir + searchMatches.length) % searchMatches.length;
    setSearchCursor(nextIdx);
    centerOnNode(searchMatches[nextIdx].id);
  }

  // Generate Mindmap
  async function handleGenerate(e?: React.FormEvent) {
    e?.preventDefault();
    if (!aiEnabled) {
      toast.error("AI features are turned off in Settings.");
      return;
    }

    if (sourceMode === "notes" && selectedNoteIds.length === 0 && !conceptPrompt.trim()) {
      toast.error("Select at least one uploaded note or enter a focus prompt.");
      return;
    }
    if (sourceMode === "concept" && !conceptPrompt.trim()) {
      toast.error("Enter a concept or topic prompt to visualize.");
      return;
    }

    genAbortRef.current?.abort();
    const controller = new AbortController();
    genAbortRef.current = controller;
    setGenerating(true);

    try {
      const data = await postWithStreamOrRelay<{
        mindmap: SavedMindmap;
        model?: string | null;
      }>({
        url: "/api/ai/mindmap",
        signal: controller.signal,
        body: {
          action: "generate",
          sourceMode,
          subjectId:
            sourceMode === "subject"
              ? selectedSubjectId || null
              : sourceMode === "concept" && selectedSubjectId
                ? selectedSubjectId
                : null,
          moduleId:
            sourceMode === "subject" && selectedModuleId !== "ALL"
              ? selectedModuleId
              : null,
          topicId:
            sourceMode === "subject" && selectedTopicId !== "ALL"
              ? selectedTopicId
              : null,
          noteIds: sourceMode === "notes" ? selectedNoteIds : [],
          conceptPrompt: conceptPrompt.trim() || null,
          depth,
          layout: layoutMode,
        },
      });

      const created: SavedMindmap = data.mindmap;
      setActiveMindmap(created);
      setGraph(created.graph);
      setCollapsedIds(new Set());
      setSelectedNodeId(created.graph.rootId);
      setInspectorTab("details");
      setNodeQuiz(null);
      setQuizAnswers({});
      setSavedMindmaps((prev) => [
        created,
        ...prev.filter((m) => m.id !== created.id),
      ]);
      toast.success(
        `Generated "${created.title}" (${created.graph.nodes.length} nodes${data.model ? ` • ${data.model}` : ""})`,
      );
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        toast.info("Mindmap generation stopped");
      } else if (err instanceof LocalLlmRelayError && err.info.isCorsOrNetwork) {
        toast.error(err.message, {
          description: err.info.hints[0] || "Check Ollama/local server CORS settings in Settings -> AI Engine.",
        });
      } else {
        toast.error(
          err instanceof Error ? err.message : "Failed to generate mindmap",
        );
      }
    } finally {
      setGenerating(false);
    }
  }

  // Expand branch with AI
  async function handleExpandBranch(node: MindmapNode) {
    if (!graph) return;
    if (!aiEnabled) {
      toast.error("AI features are turned off in Settings.");
      return;
    }

    setExpandingNodeId(node.id);
    try {
      const data = await postWithStreamOrRelay<{
        graph: MindmapGraph;
        mindmap?: SavedMindmap | null;
        addedNodes?: MindmapNode[];
      }>({
        url: "/api/ai/mindmap",
        body: {
          action: "expand",
          mindmapId: activeMindmap?.id || null,
          graph,
          nodeId: node.id,
          focusPrompt: expandFocus.trim() || null,
          subjectId: activeMindmap?.subjectId || selectedSubjectId || null,
        },
      });

      const nextGraph: MindmapGraph = data.graph;
      setGraph(nextGraph);
      setCollapsedIds((prev) => {
        const next = new Set(prev);
        next.delete(node.id);
        return next;
      });
      setExpandFocus("");
      if (data.mindmap) {
        setActiveMindmap(data.mindmap);
        setSavedMindmaps((prev) => [
          data.mindmap!,
          ...prev.filter((m) => m.id !== data.mindmap!.id),
        ]);
      }
      toast.success(
        `Added ${data.addedNodes?.length || 0} sub-concepts under "${node.label}"`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to expand branch",
      );
    } finally {
      setExpandingNodeId(null);
    }
  }

  // Quiz on selected node
  async function handleQuizNode(node: MindmapNode) {
    if (!graph) return;
    if (!aiEnabled) {
      toast.error("AI features are turned off in Settings.");
      return;
    }

    setInspectorTab("quiz");
    setQuizLoading(true);
    setNodeQuiz(null);
    setQuizAnswers({});

    const parentNode = node.parentId
      ? graph.nodes.find((n) => n.id === node.parentId)
      : null;
    const siblingLabels = graph.nodes
      .filter((n) => n.parentId === node.parentId && n.id !== node.id)
      .map((n) => n.label)
      .slice(0, 8);

    try {
      const data = await postWithStreamOrRelay<{ quiz: MindmapNodeQuiz }>({
        url: "/api/ai/mindmap",
        body: {
          action: "quiz",
          graphTitle: graph.title,
          node,
          parentLabel: parentNode?.label || null,
          siblingLabels,
        },
      });
      setNodeQuiz(data.quiz);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to generate node quiz",
      );
      setInspectorTab("details");
    } finally {
      setQuizLoading(false);
    }
  }

  // Persist layout mode change if viewing a saved mindmap
  async function handleLayoutChange(nextLayout: MindmapLayoutMode) {
    setLayoutMode(nextLayout);
    if (activeMindmap && graph) {
      try {
        await fetch("/api/ai/mindmap", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "save",
            id: activeMindmap.id,
            title: activeMindmap.title,
            sourceMode: activeMindmap.sourceMode,
            subjectId: activeMindmap.subjectId,
            subjectName: activeMindmap.subjectName,
            moduleId: activeMindmap.moduleId,
            topicId: activeMindmap.topicId,
            noteIds: activeMindmap.noteIds,
            prompt: activeMindmap.prompt,
            layout: nextLayout,
            model: activeMindmap.model,
            graph,
          }),
        });
        setSavedMindmaps((prev) =>
          prev.map((m) =>
            m.id === activeMindmap.id ? { ...m, layout: nextLayout } : m,
          ),
        );
      } catch {
        // Non-blocking
      }
    }
  }

  async function handleDeleteSaved(id: string) {
    try {
      const res = await fetch(`/api/ai/mindmap?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete");
      setSavedMindmaps((prev) => prev.filter((m) => m.id !== id));
      if (activeMindmap?.id === id) {
        setActiveMindmap(null);
      }
      toast.success("Mindmap deleted");
    } catch {
      toast.error("Could not delete mindmap");
    }
  }

  function loadSavedMindmap(item: SavedMindmap) {
    setActiveMindmap(item);
    setGraph(item.graph);
    setLayoutMode(item.layout || "radial");
    setCollapsedIds(new Set());
    setSelectedNodeId(item.graph.rootId);
    setInspectorTab("details");
    setNodeQuiz(null);
    setQuizAnswers({});
    setHistoryOpen(false);
  }

  function loadSampleMindmap() {
    setActiveMindmap(null);
    setGraph(SAMPLE_GRAPH);
    setLayoutMode("radial");
    setCollapsedIds(new Set());
    setSelectedNodeId(SAMPLE_GRAPH.rootId);
    setInspectorTab("details");
    setNodeQuiz(null);
    setQuizAnswers({});
    toast.success("Loaded interactive sample mindmap");
  }

  // Export helpers
  function copyText(key: string, text: string, label: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success(`${label} copied to clipboard`);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  function downloadFile(filename: string, content: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function handleExportSvg() {
    if (!graph || !layoutData) return;
    const svg = buildStandaloneSvg(
      graph,
      layoutData.positions,
      layoutData.visibleIds,
      layoutMode,
      showCrossLinks,
    );
    const slug = graph.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    downloadFile(`${slug || "mindmap"}.svg`, svg, "image/svg+xml");
    toast.success("Exported standalone SVG");
  }

  function handleExportJson() {
    if (!graph) return;
    const slug = graph.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    downloadFile(
      `${slug || "mindmap"}.json`,
      JSON.stringify(graph, null, 2),
      "application/json",
    );
    toast.success("Exported Mindmap JSON");
  }

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        setSelectedNodeId(null);
      } else if (e.key === "=" || e.key === "+") {
        setZoom((z) => Math.min(2.2, Number((z + 0.12).toFixed(2))));
      } else if (e.key === "-") {
        setZoom((z) => Math.max(0.24, Number((z - 0.12).toFixed(2))));
      } else if (e.key === "0") {
        fitToView();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fitToView]);

  const selectedNode = useMemo(
    () =>
      graph && selectedNodeId
        ? graph.nodes.find((n) => n.id === selectedNodeId) || null
        : null,
    [graph, selectedNodeId],
  );

  const selectedParent = useMemo(
    () =>
      graph && selectedNode?.parentId
        ? graph.nodes.find((n) => n.id === selectedNode.parentId) || null
        : null,
    [graph, selectedNode],
  );

  const selectedChildren = useMemo(
    () =>
      graph && selectedNode
        ? graph.nodes.filter((n) => n.parentId === selectedNode.id)
        : [],
    [graph, selectedNode],
  );

  const selectedCrossLinks = useMemo(() => {
    if (!graph || !selectedNode) return [];
    const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
    return graph.edges
      .filter(
        (e) =>
          e.kind !== "hierarchy" &&
          (e.source === selectedNode.id || e.target === selectedNode.id),
      )
      .map((e) => {
        const isOutgoing = e.source === selectedNode.id;
        const peer = nodeMap.get(isOutgoing ? e.target : e.source);
        return peer ? { edge: e, peer, isOutgoing } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [graph, selectedNode]);

  const mermaidPreview = useMemo(() => {
    if (!graph) return "";
    return exportMindmapToMermaid(graph, { style: mermaidStyle });
  }, [graph, mermaidStyle]);

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return savedMindmaps;
    return savedMindmaps.filter((m) =>
      `${m.title} ${m.subjectName || ""} ${m.prompt || ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [savedMindmaps, historyQuery]);

  function toggleNoteSelection(id: string) {
    setSelectedNoteIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function toggleCollapse(nodeId: string, e: React.MouseEvent) {
    e.stopPropagation();
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }

  return (
    <div className="space-y-5">
      {/* AI Disabled Banner */}
      {aiStatusLoaded && !aiEnabled && (
        <div className="glass-card border-amber-500/35 bg-amber-500/[0.06] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span className="text-foreground">
              AI generation is paused in Settings. You can still inspect saved mindmaps, explore the sample graph, and export SVG/Mermaid/JSON.
            </span>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link href="/settings">Open Settings</Link>
          </Button>
        </div>
      )}

      {/* Generator Control Card */}
      <div className="glass-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-glass-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-xl bg-primary/15 border border-primary/35 flex items-center justify-center shrink-0">
              <Network className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground truncate">
                  Generate Concept Mindmap
                </h2>
                {savedMindmaps.length > 0 && (
                  <Badge variant="outline" className="text-[11px]">
                    {savedMindmaps.length} saved
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground truncate">
                Grounded in your syllabus, uploaded PDFs, or any custom topic
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setHistoryOpen(true)}
              className="gap-1.5"
            >
              <History className="h-3.5 w-3.5 text-primary" />
              <span>History ({savedMindmaps.length})</span>
            </Button>
            {!graph && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={loadSampleMindmap}
                className="gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Try Example</span>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setGeneratorCollapsed((c) => !c)}
              className="gap-1 text-xs"
            >
              <span>{generatorCollapsed ? "Show Builder" : "Hide Builder"}</span>
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 transition-transform",
                  generatorCollapsed && "-rotate-90",
                )}
              />
            </Button>
          </div>
        </div>

        {!generatorCollapsed && (
          <form onSubmit={handleGenerate} className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SegmentedControl
                value={sourceMode}
                onChange={setSourceMode}
                options={[
                  { value: "subject", label: "Subject / Topic" },
                  { value: "notes", label: "Uploaded Notes" },
                  { value: "concept", label: "Custom Concept" },
                ]}
              />

              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Detail:</span>
                <SegmentedControl
                  value={depth}
                  onChange={setDepth}
                  options={[
                    { value: "compact", label: "Compact" },
                    { value: "standard", label: "Standard" },
                    { value: "deep", label: "Deep" },
                  ]}
                />
              </div>
            </div>

            {sourceMode === "subject" && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Subject</Label>
                  <Select
                    value={selectedSubjectId}
                    onValueChange={(v) => {
                      setSelectedSubjectId(v);
                      setSelectedModuleId("ALL");
                      setSelectedTopicId("ALL");
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose a subject" />
                    </SelectTrigger>
                    <SelectContent>
                      {subjects.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                          {s.code ? ` (${s.code})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    Module (Optional)
                  </Label>
                  <Select
                    value={selectedModuleId}
                    onValueChange={(v) => {
                      setSelectedModuleId(v);
                      setSelectedTopicId("ALL");
                    }}
                    disabled={!activeSubject || activeSubject.modules.length === 0}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="All Modules" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Modules Overview</SelectItem>
                      {activeSubject?.modules.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    Topic (Optional)
                  </Label>
                  <Select
                    value={selectedTopicId}
                    onValueChange={setSelectedTopicId}
                    disabled={!activeModule || activeModule.topics.length === 0}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Whole Module" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Whole Module</SelectItem>
                      {activeModule?.topics.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {sourceMode === "notes" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    value={noteFilterSubject}
                    onValueChange={setNoteFilterSubject}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Filter by Subject" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Subjects</SelectItem>
                      {subjects.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={noteSearch}
                      onChange={(e) => setNoteSearch(e.target.value)}
                      placeholder="Filter uploaded notes..."
                      className="pl-8"
                    />
                  </div>
                </div>

                {filteredNotes.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-glass-border p-4 text-center text-xs text-muted-foreground">
                    No uploaded notes match.{" "}
                    <Link href="/notes" className="text-primary underline">
                      Upload notes
                    </Link>{" "}
                    first or switch to Custom Concept.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
                    {filteredNotes.map((n) => {
                      const picked = selectedNoteIds.includes(n.id);
                      return (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => toggleNoteSelection(n.id)}
                          className={cn(
                            "flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer",
                            picked
                              ? "border-primary/60 bg-primary/15 text-foreground shadow-[0_0_16px_-8px_var(--ss-glow)]"
                              : "border-glass-border bg-input/40 text-muted-foreground hover:text-foreground hover:border-primary/35",
                          )}
                        >
                          <FileText
                            className={cn(
                              "h-4 w-4 shrink-0",
                              picked ? "text-primary" : "text-muted-foreground",
                            )}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium truncate">
                              {n.title}
                            </p>
                            <p className="text-[11px] opacity-75 truncate">
                              {n.subject?.name || n.fileName}
                            </p>
                          </div>
                          {picked && (
                            <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
              <div className="flex-1 space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  {sourceMode === "concept"
                    ? "Concept, Theorem, or Study Prompt"
                    : "Optional Focus Angle (e.g., exam pitfalls, derivations, algorithms)"}
                </Label>
                <Input
                  value={conceptPrompt}
                  onChange={(e) => setConceptPrompt(e.target.value)}
                  placeholder={
                    sourceMode === "concept"
                      ? "e.g. Nernst Equation & Electrochemical Cells, or Red-Black Tree Rotations..."
                      : "Optional focus (leave blank for full structured coverage)..."
                  }
                />
              </div>

              {sourceMode === "concept" && subjects.length > 0 && (
                <div className="sm:w-56 space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    Ground in Subject (Optional)
                  </Label>
                  <Select
                    value={selectedSubjectId || "NONE"}
                    onValueChange={(v) =>
                      setSelectedSubjectId(v === "NONE" ? "" : v)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="No subject grounding" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NONE">Standalone Concept</SelectItem>
                      {subjects.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="flex items-center gap-2 shrink-0">
                {generating ? (
                  <>
                    <Button
                      type="button"
                      variant="destructive"
                      onClick={() => genAbortRef.current?.abort()}
                      className="gap-1.5"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      <span>Stop ({genElapsed}s)</span>
                    </Button>
                  </>
                ) : (
                  <Button
                    type="submit"
                    variant="glow"
                    disabled={!aiEnabled || catalogLoading}
                    className="gap-2"
                  >
                    <Wand2 className="h-4 w-4" />
                    <span>Generate Mindmap</span>
                  </Button>
                )}
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Interactive Studio Workspace */}
      {!graph ? (
        <div className="glass-card p-10 text-center space-y-4">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-primary/15 border border-primary/35 flex items-center justify-center shadow-[0_0_24px_-6px_var(--ss-glow)]">
            <Network className="h-7 w-7 text-primary" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h3 className="text-lg font-semibold text-foreground">
              Interactive Concept Mindmap Studio
            </h3>
            <p className="text-sm text-muted-foreground">
              Visualize how theorems, formulas, code patterns, and exam pitfalls connect across your courses. Pick a Subject, Uploaded Notes, or Custom Concept above — or load an interactive sample right now.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={loadSampleMindmap}
              className="gap-2"
            >
              <Sparkles className="h-4 w-4 text-primary" />
              <span>Explore Sample Mindmap</span>
            </Button>
            {savedMindmaps.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setHistoryOpen(true)}
                className="gap-2"
              >
                <History className="h-4 w-4" />
                <span>Open Saved ({savedMindmaps.length})</span>
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Main Interactive Canvas */}
          <div
            className={cn(
              "glass-card overflow-hidden flex flex-col",
              selectedNode ? "xl:col-span-8" : "xl:col-span-12",
            )}
          >
            {/* Canvas Top Toolbar */}
            <div className="px-4 py-3 border-b border-glass-border flex flex-wrap items-center justify-between gap-2.5 bg-card/60">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-semibold text-foreground truncate">
                    {graph.title}
                  </h3>
                  <Badge variant="outline" className="text-[11px]">
                    {graph.nodes.length} nodes
                  </Badge>
                  {graph.edges.length > 0 && (
                    <Badge variant="secondary" className="text-[11px]">
                      {graph.edges.length} cross-links
                    </Badge>
                  )}
                  {activeMindmap?.subjectName && (
                    <Badge variant="default" className="text-[11px]">
                      {activeMindmap.subjectName}
                    </Badge>
                  )}
                </div>
                {graph.subtitle && (
                  <p className="text-xs text-muted-foreground truncate mt-0.5">
                    {graph.subtitle}
                  </p>
                )}
              </div>

              {/* Layout Switcher */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex items-center rounded-xl border border-glass-border bg-muted/70 p-0.5 gap-0.5">
                  {(
                    [
                      { id: "radial", label: "Radial", icon: Network },
                      { id: "tree", label: "Tree", icon: GitBranch },
                      { id: "flow", label: "Flow", icon: Workflow },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = layoutMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleLayoutChange(opt.id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all cursor-pointer",
                          active
                            ? "bg-primary/20 text-foreground border border-primary/40"
                            : "text-muted-foreground hover:text-foreground border border-transparent",
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Export Actions */}
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleExportSvg}
                    title="Download SVG"
                    className="h-8 px-2.5 text-xs gap-1"
                  >
                    <ImageIcon className="h-3.5 w-3.5 text-primary" />
                    <span className="hidden sm:inline">SVG</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setMermaidOpen(true)}
                    title="Export / Copy Mermaid"
                    className="h-8 px-2.5 text-xs gap-1"
                  >
                    <FileCode2 className="h-3.5 w-3.5 text-secondary" />
                    <span className="hidden sm:inline">Mermaid</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleExportJson}
                    title="Download JSON"
                    className="h-8 px-2.5 text-xs gap-1"
                  >
                    <FileJson className="h-3.5 w-3.5 text-accent" />
                    <span className="hidden sm:inline">JSON</span>
                  </Button>
                </div>
              </div>
            </div>

            {/* Canvas Secondary Controls: Search, Cross-links, Expand/Collapse */}
            <div className="px-4 py-2 border-b border-glass-border/70 flex flex-wrap items-center justify-between gap-2 bg-background/40">
              <div className="flex items-center gap-2 flex-1 min-w-[200px] max-w-sm">
                <div className="relative flex-1">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    value={graphSearch}
                    onChange={(e) => {
                      setGraphSearch(e.target.value);
                      setSearchCursor(0);
                    }}
                    placeholder="Search nodes, formulas, tips..."
                    className="h-8 pl-8 pr-14 text-xs"
                  />
                  {graphSearch && (
                    <button
                      type="button"
                      onClick={() => setGraphSearch("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {graphSearch.trim() && (
                  <div className="flex items-center gap-1 text-[11px] text-muted-foreground shrink-0">
                    <span className="tabular-nums">
                      {searchMatches.length === 0
                        ? "0"
                        : `${(searchCursor % searchMatches.length) + 1}/${searchMatches.length}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepSearchMatch(-1)}
                      disabled={searchMatches.length === 0}
                      className="p-1 rounded hover:bg-glass-hover disabled:opacity-40 cursor-pointer"
                      aria-label="Previous match"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stepSearchMatch(1)}
                      disabled={searchMatches.length === 0}
                      className="p-1 rounded hover:bg-glass-hover disabled:opacity-40 cursor-pointer"
                      aria-label="Next match"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {graph.edges.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowCrossLinks((s) => !s)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all cursor-pointer",
                      showCrossLinks
                        ? "border-secondary/45 bg-secondary/15 text-foreground"
                        : "border-glass-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Layers className="h-3 w-3 text-secondary" />
                    <span>Cross-links</span>
                  </button>
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => setCollapsedIds(new Set())}
                  disabled={collapsedIds.size === 0}
                >
                  Expand All
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => {
                    const level1Ids = graph.nodes
                      .filter((n) => n.parentId === graph.rootId)
                      .map((n) => n.id);
                    setCollapsedIds(new Set(level1Ids));
                  }}
                >
                  Collapse Branches
                </Button>
              </div>
            </div>

            {/* Interactive SVG + HTML Graph Viewport */}
            <div
              ref={viewportRef}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest("[data-mindmap-node]")) {
                  return;
                }
                setIsPanning(true);
                panStartRef.current = {
                  x: e.clientX,
                  y: e.clientY,
                  px: pan.x,
                  py: pan.y,
                };
              }}
              onPointerMove={(e) => {
                if (!isPanning || !panStartRef.current) return;
                const dx = e.clientX - panStartRef.current.x;
                const dy = e.clientY - panStartRef.current.y;
                setPan({
                  x: panStartRef.current.px + dx,
                  y: panStartRef.current.py + dy,
                });
              }}
              onPointerUp={() => {
                setIsPanning(false);
                panStartRef.current = null;
              }}
              onPointerLeave={() => {
                setIsPanning(false);
                panStartRef.current = null;
              }}
              className={cn(
                "relative h-[560px] lg:h-[640px] w-full overflow-hidden select-none bg-[#05060c]/60",
                "bg-[radial-gradient(circle_at_center,rgba(34,211,238,0.06),transparent_65%)]",
                isPanning ? "cursor-grabbing" : "cursor-grab",
              )}
            >
              {/* Subtle Dot Grid */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-35"
                style={{
                  backgroundImage:
                    "radial-gradient(circle, var(--ss-grid-line) 1.2px, transparent 1.2px)",
                  backgroundSize: "24px 24px",
                  backgroundPosition: `${pan.x}px ${pan.y}px`,
                }}
              />

              {/* Transformed Origin Layer (0,0 centered in viewport) */}
              {layoutData && (
                <div
                  className="absolute left-1/2 top-1/2 origin-center"
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transition: isPanning
                      ? "none"
                      : "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                >
                  {/* SVG Edges Layer */}
                  <svg
                    className="overflow-visible pointer-events-none absolute left-0 top-0"
                    width="1"
                    height="1"
                  >
                    <defs>
                      <marker
                        id="mm-arrow-cross"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 10 5 L 0 9 z" fill="#818cf8" />
                      </marker>
                      <marker
                        id="mm-arrow-prereq"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 10 5 L 0 9 z" fill="#fbbf24" />
                      </marker>
                      <marker
                        id="mm-arrow-contrast"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 10 5 L 0 9 z" fill="#fb7185" />
                      </marker>
                    </defs>

                    {/* Hierarchy Edges */}
                    {graph.nodes.map((node) => {
                      if (
                        !layoutData.visibleIds.has(node.id) ||
                        !node.parentId ||
                        !layoutData.visibleIds.has(node.parentId)
                      ) {
                        return null;
                      }
                      const pPos = layoutData.positions.get(node.parentId);
                      const cPos = layoutData.positions.get(node.id);
                      if (!pPos || !cPos) return null;

                      const highlighted =
                        selectedNodeId === node.id ||
                        selectedNodeId === node.parentId;

                      return (
                        <path
                          key={`h-${node.parentId}-${node.id}`}
                          d={buildHierarchyCurve(pPos, cPos, layoutMode)}
                          fill="none"
                          stroke={
                            highlighted
                              ? "var(--ss-primary)"
                              : "rgba(148, 163, 184, 0.36)"
                          }
                          strokeWidth={highlighted ? 2.6 : 1.7}
                          className="transition-colors duration-150"
                        />
                      );
                    })}

                    {/* Cross-link Edges */}
                    {showCrossLinks &&
                      graph.edges.map((edge: MindmapEdge) => {
                        if (edge.kind === "hierarchy") return null;
                        if (
                          !layoutData.visibleIds.has(edge.source) ||
                          !layoutData.visibleIds.has(edge.target)
                        ) {
                          return null;
                        }
                        const sPos = layoutData.positions.get(edge.source);
                        const tPos = layoutData.positions.get(edge.target);
                        if (!sPos || !tPos) return null;

                        const { path, labelX, labelY } = buildCrossLinkCurve(
                          sPos,
                          tPos,
                        );
                        const isConnected =
                          selectedNodeId === edge.source ||
                          selectedNodeId === edge.target;
                        const color =
                          edge.kind === "prerequisite"
                            ? "#fbbf24"
                            : edge.kind === "contrast"
                              ? "#fb7185"
                              : "#818cf8";
                        const markerId =
                          edge.kind === "prerequisite"
                            ? "url(#mm-arrow-prereq)"
                            : edge.kind === "contrast"
                              ? "url(#mm-arrow-contrast)"
                              : "url(#mm-arrow-cross)";

                        return (
                          <g
                            key={edge.id}
                            opacity={
                              selectedNodeId && !isConnected ? 0.35 : 0.9
                            }
                          >
                            <path
                              d={path}
                              fill="none"
                              stroke={color}
                              strokeWidth={isConnected ? 2.2 : 1.5}
                              strokeDasharray="6 4"
                              markerEnd={markerId}
                            />
                            {edge.label && (
                              <g transform={`translate(${labelX}, ${labelY})`}>
                                <rect
                                  x={-Math.min(64, Math.max(30, edge.label.length * 3.4))}
                                  y={-10}
                                  width={Math.min(128, Math.max(60, edge.label.length * 6.8))}
                                  height={20}
                                  rx={6}
                                  fill="#090b14"
                                  stroke={color}
                                  strokeOpacity={0.55}
                                />
                                <text
                                  x={0}
                                  y={3.5}
                                  textAnchor="middle"
                                  fill="#e2e8f0"
                                  fontSize="10"
                                  fontWeight="500"
                                >
                                  {edge.label.slice(0, 20)}
                                </text>
                              </g>
                            )}
                          </g>
                        );
                      })}
                  </svg>

                  {/* HTML Interactive Node Cards */}
                  {graph.nodes.map((node) => {
                    if (!layoutData.visibleIds.has(node.id)) return null;
                    const pos = layoutData.positions.get(node.id);
                    if (!pos) return null;

                    const isRoot = node.id === graph.rootId;
                    const isSelected = selectedNodeId === node.id;
                    const hasSearch = graphSearch.trim().length > 0;
                    const isSearchMatch = searchMatchIds.has(node.id);
                    const totalChildren =
                      (layoutData.childrenMap.get(node.id) || []).length;
                    const hiddenCount =
                      layoutData.hiddenDescendants.get(node.id) || 0;
                    const isCollapsed = collapsedIds.has(node.id);
                    const impStyle = IMPORTANCE_STYLES[node.importance];

                    return (
                      <div
                        key={node.id}
                        data-mindmap-node="true"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedNodeId(node.id);
                          setInspectorTab("details");
                          setNodeQuiz(null);
                          setQuizAnswers({});
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedNodeId(node.id);
                          }
                        }}
                        style={{
                          left: `${pos.x}px`,
                          top: `${pos.y}px`,
                          width: `${pos.width}px`,
                          minHeight: `${pos.height}px`,
                          transform: "translate(-50%, -50%)",
                        }}
                        className={cn(
                          "absolute rounded-2xl border px-3 py-2 text-left transition-all duration-150 cursor-pointer backdrop-blur-md group",
                          impStyle.card,
                          isRoot &&
                            "border-primary bg-gradient-to-br from-primary/20 via-card/95 to-secondary/15 ring-1 ring-primary/30",
                          isSelected &&
                            "ring-2 ring-primary border-primary scale-[1.03] z-20",
                          hasSearch && !isSearchMatch && "opacity-30",
                          hasSearch &&
                            isSearchMatch &&
                            "ring-2 ring-amber-400 border-amber-400/80 z-20",
                        )}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={cn(
                                "h-2 w-2 rounded-full shrink-0",
                                impStyle.dot,
                              )}
                            />
                            <span
                              className={cn(
                                "leading-tight line-clamp-2 text-foreground",
                                isRoot
                                  ? "text-xs font-bold"
                                  : node.importance === "core"
                                    ? "text-xs font-semibold"
                                    : "text-[11.5px] font-medium",
                              )}
                            >
                              {node.label}
                            </span>
                          </div>
                        </div>

                        {/* Micro Indicators */}
                        {(node.formula || node.codeSnippet || node.examTip) && (
                          <div className="mt-1.5 flex items-center gap-1 flex-wrap">
                            {node.formula && (
                              <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[9.5px] font-mono bg-primary/12 text-accent border border-primary/25">
                                fx
                              </span>
                            )}
                            {node.codeSnippet && (
                              <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[9.5px] font-mono bg-secondary/15 text-secondary border border-secondary/25">
                                {"</>"}
                              </span>
                            )}
                            {node.examTip && (
                              <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[9.5px] bg-amber-500/15 text-amber-300 border border-amber-500/25">
                                Tip
                              </span>
                            )}
                          </div>
                        )}

                        {/* Collapse / Expand Pill */}
                        {totalChildren > 0 && (
                          <button
                            type="button"
                            onClick={(e) => toggleCollapse(node.id, e)}
                            title={
                              isCollapsed
                                ? `Expand ${hiddenCount} child nodes`
                                : "Collapse branch"
                            }
                            className={cn(
                              "absolute -bottom-2.5 right-3 inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold transition-all cursor-pointer shadow-sm",
                              isCollapsed
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-glass-border bg-card text-muted-foreground hover:text-foreground hover:border-primary/50",
                            )}
                          >
                            {isCollapsed ? (
                              <>
                                <Plus className="h-2.5 w-2.5" />
                                <span>{hiddenCount}</span>
                              </>
                            ) : (
                              <Minus className="h-2.5 w-2.5" />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Floating Zoom & Fit Controls */}
              <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-xl border border-glass-border bg-card/90 backdrop-blur-md p-1 shadow-lg">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={() =>
                    setZoom((z) => Math.max(0.24, Number((z - 0.14).toFixed(2))))
                  }
                  title="Zoom out (-)"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </Button>
                <span className="px-1.5 text-[11px] tabular-nums text-muted-foreground min-w-[42px] text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={() =>
                    setZoom((z) => Math.min(2.2, Number((z + 0.14).toFixed(2))))
                  }
                  title="Zoom in (+)"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </Button>
                <div className="w-px h-4 bg-glass-border mx-0.5" />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px] gap-1"
                  onClick={() => fitToView()}
                  title="Fit graph to view (0)"
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>Fit</span>
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  title="Reset 100%"
                >
                  <RotateCcw className="h-3 w-3" />
                </Button>
              </div>

              {/* Legend */}
              <div className="hidden sm:flex absolute bottom-3 right-3 items-center gap-3 rounded-xl border border-glass-border bg-card/85 backdrop-blur-md px-3 py-1.5 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-primary" /> Core
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-secondary" /> Supporting
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-muted-foreground" /> Detail
                </span>
                <span className="text-border">|</span>
                <span>Drag canvas • Scroll to zoom • Click node to inspect</span>
              </div>
            </div>
          </div>

          {/* Side Node Inspector */}
          {selectedNode && (
            <aside className="xl:col-span-4 glass-card overflow-hidden flex flex-col max-h-[750px]">
              {/* Inspector Header */}
              <div className="px-4 py-3.5 border-b border-glass-border flex items-start justify-between gap-2 bg-card/70">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium",
                        IMPORTANCE_STYLES[selectedNode.importance].badge,
                      )}
                    >
                      {IMPORTANCE_STYLES[selectedNode.importance].label}
                    </span>
                    {selectedParent && (
                      <button
                        type="button"
                        onClick={() => centerOnNode(selectedParent.id)}
                        className="text-[11px] text-muted-foreground hover:text-primary truncate max-w-[180px] cursor-pointer"
                      >
                        ↑ {selectedParent.label}
                      </button>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-foreground leading-snug">
                    {selectedNode.label}
                  </h3>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 shrink-0"
                  onClick={() => setSelectedNodeId(null)}
                  aria-label="Close inspector"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              {/* Inspector Tabs (Details vs Mini-Quiz) */}
              <div className="px-4 pt-2.5 border-b border-glass-border/70 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setInspectorTab("details")}
                  className={cn(
                    "px-2.5 py-1.5 text-xs font-medium border-b-2 transition-colors cursor-pointer",
                    inspectorTab === "details"
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  Concept Breakdown
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (nodeQuiz?.nodeId === selectedNode.id) {
                      setInspectorTab("quiz");
                    } else {
                      handleQuizNode(selectedNode);
                    }
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border-b-2 transition-colors cursor-pointer",
                    inspectorTab === "quiz"
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  <HelpCircle className="h-3.5 w-3.5 text-primary" />
                  <span>Quick Quiz</span>
                </button>
              </div>

              {/* Inspector Body */}
              <div className="p-4 overflow-y-auto space-y-4 flex-1">
                {inspectorTab === "details" ? (
                  <>
                    {/* Detailed Explanation with KaTeX */}
                    <div className="rounded-xl border border-glass-border/80 bg-background/45 p-3.5">
                      <MarkdownRenderer content={selectedNode.summary} />
                    </div>

                    {/* Formula Block */}
                    {selectedNode.formula && (
                      <div className="rounded-xl border border-primary/30 bg-primary/[0.06] p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                            Key Formula / Relation
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyText(
                                "formula",
                                selectedNode.formula!,
                                "Formula",
                              )
                            }
                            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            {copiedKey === "formula" ? (
                              <Check className="h-3 w-3 text-success" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>Copy</span>
                          </button>
                        </div>
                        <MarkdownRenderer
                          content={
                            selectedNode.formula.includes("$")
                              ? selectedNode.formula
                              : `$$${selectedNode.formula}$$`
                          }
                        />
                      </div>
                    )}

                    {/* Code Snippet Block */}
                    {selectedNode.codeSnippet && (
                      <div className="rounded-xl border border-secondary/30 bg-[#070914] p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-secondary">
                            <Code2 className="h-3.5 w-3.5" />
                            Code / Algorithm
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyText(
                                "code",
                                selectedNode.codeSnippet!,
                                "Code snippet",
                              )
                            }
                            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            {copiedKey === "code" ? (
                              <Check className="h-3 w-3 text-success" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>Copy</span>
                          </button>
                        </div>
                        <pre className="overflow-x-auto text-xs font-mono text-foreground/95 leading-relaxed">
                          <code>{selectedNode.codeSnippet}</code>
                        </pre>
                      </div>
                    )}

                    {/* Exam Pitfall / Tip */}
                    {selectedNode.examTip && (
                      <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.08] p-3.5 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Exam Pitfall & Tip</span>
                        </div>
                        <MarkdownRenderer
                          content={selectedNode.examTip}
                          className="text-xs"
                        />
                      </div>
                    )}

                    {/* Connected Children & Cross-Links */}
                    {(selectedChildren.length > 0 ||
                      selectedCrossLinks.length > 0) && (
                      <div className="space-y-2.5 pt-1">
                        {selectedChildren.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                              Sub-Concepts ({selectedChildren.length})
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {selectedChildren.map((ch) => (
                                <button
                                  key={ch.id}
                                  type="button"
                                  onClick={() => centerOnNode(ch.id)}
                                  className="rounded-lg border border-glass-border bg-input/60 hover:border-primary/50 hover:bg-primary/10 px-2.5 py-1 text-xs text-foreground transition-colors cursor-pointer"
                                >
                                  {ch.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {selectedCrossLinks.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                              Cross-Links ({selectedCrossLinks.length})
                            </p>
                            <div className="space-y-1.5">
                              {selectedCrossLinks.map(
                                ({ edge, peer, isOutgoing }) => (
                                  <button
                                    key={edge.id}
                                    type="button"
                                    onClick={() => centerOnNode(peer.id)}
                                    className="w-full flex items-center justify-between gap-2 rounded-lg border border-secondary/30 bg-secondary/10 hover:bg-secondary/20 px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer"
                                  >
                                    <span className="truncate text-foreground font-medium">
                                      {isOutgoing ? "→" : "←"} {peer.label}
                                    </span>
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] shrink-0"
                                    >
                                      {edge.label || edge.kind}
                                    </Badge>
                                  </button>
                                ),
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Quick Actions */}
                    <div className="rounded-xl border border-glass-border bg-card/60 p-3.5 space-y-2.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Quick Actions
                      </p>

                      <div className="flex items-center gap-2">
                        <Input
                          value={expandFocus}
                          onChange={(e) => setExpandFocus(e.target.value)}
                          placeholder="Optional expansion angle..."
                          className="h-8 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={
                            !aiEnabled || expandingNodeId === selectedNode.id
                          }
                          onClick={() => handleExpandBranch(selectedNode)}
                          className="h-8 shrink-0 gap-1.5 text-xs"
                        >
                          {expandingNodeId === selectedNode.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          <span>Expand branch with AI</span>
                        </Button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={!aiEnabled || quizLoading}
                          onClick={() => handleQuizNode(selectedNode)}
                          className="h-8 text-xs gap-1.5"
                        >
                          <HelpCircle className="h-3.5 w-3.5" />
                          <span>Quiz me on this node</span>
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            copyText(
                              "mermaid-node",
                              exportMindmapToMermaid(graph, {
                                style: "flowchart",
                                focusNodeId: selectedNode.id,
                              }),
                              "Branch Mermaid",
                            )
                          }
                          className="h-8 text-xs gap-1.5"
                        >
                          {copiedKey === "mermaid-node" ? (
                            <Check className="h-3.5 w-3.5 text-success" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>Copy Mermaid</span>
                        </Button>
                      </div>

                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="w-full h-8 text-xs justify-between"
                      >
                        <Link
                          href={`/chat?auto=1&topic=${encodeURIComponent(
                            `${selectedNode.label} (${graph.title})`,
                          )}`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <BookOpen className="h-3.5 w-3.5 text-primary" />
                            Deep-dive in AI Tutor
                          </span>
                          <ExternalLink className="h-3 w-3 opacity-70" />
                        </Link>
                      </Button>
                    </div>
                  </>
                ) : (
                  /* Inline Node Mini-Quiz Tab */
                  <div className="space-y-3">
                    {quizLoading ? (
                      <div className="py-12 text-center space-y-2.5">
                        <Loader2 className="h-6 w-6 animate-spin text-primary mx-auto" />
                        <p className="text-xs text-muted-foreground">
                          Crafting 3 exam-ready questions on &ldquo;{selectedNode.label}&rdquo;...
                        </p>
                      </div>
                    ) : nodeQuiz ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-medium text-muted-foreground">
                            {Object.keys(quizAnswers).length}/
                            {nodeQuiz.questions.length} answered
                          </p>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs gap-1"
                            onClick={() => handleQuizNode(selectedNode)}
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>New Quiz</span>
                          </Button>
                        </div>

                        {nodeQuiz.questions.map((q, qIdx) => {
                          const pickedIdx = quizAnswers[q.id];
                          const answered = pickedIdx !== undefined;
                          return (
                            <div
                              key={q.id}
                              className="rounded-xl border border-glass-border bg-background/50 p-3.5 space-y-2.5"
                            >
                              <div className="text-xs font-semibold text-foreground">
                                <span className="text-primary mr-1.5">
                                  Q{qIdx + 1}.
                                </span>
                                <MarkdownRenderer
                                  content={q.question}
                                  className="inline text-xs [&_p]:inline"
                                />
                              </div>

                              <div className="space-y-1.5">
                                {q.options.map((opt, optIdx) => {
                                  const isCorrect = optIdx === q.correctIndex;
                                  const isPicked = pickedIdx === optIdx;
                                  return (
                                    <button
                                      key={optIdx}
                                      type="button"
                                      disabled={answered}
                                      onClick={() =>
                                        setQuizAnswers((prev) => ({
                                          ...prev,
                                          [q.id]: optIdx,
                                        }))
                                      }
                                      className={cn(
                                        "w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-all cursor-pointer flex items-start gap-2",
                                        !answered &&
                                          "border-glass-border bg-input/40 hover:border-primary/50 hover:bg-primary/10",
                                        answered &&
                                          isCorrect &&
                                          "border-emerald-500/60 bg-emerald-500/15 text-foreground",
                                        answered &&
                                          isPicked &&
                                          !isCorrect &&
                                          "border-destructive/60 bg-destructive/15 text-foreground",
                                        answered &&
                                          !isPicked &&
                                          !isCorrect &&
                                          "border-glass-border/50 opacity-60",
                                      )}
                                    >
                                      <span className="font-mono text-[11px] opacity-75 shrink-0 mt-0.5">
                                        {String.fromCharCode(65 + optIdx)}.
                                      </span>
                                      <MarkdownRenderer
                                        content={opt}
                                        className="text-xs flex-1 [&_p]:my-0"
                                      />
                                      {answered && isCorrect && (
                                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>

                              {answered && (
                                <div className="rounded-lg bg-primary/[0.07] border border-primary/25 p-2.5 text-xs">
                                  <MarkdownRenderer
                                    content={q.explanation}
                                    className="text-xs [&_p]:my-0"
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </>
                    ) : null}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      {/* Saved Mindmaps History Dialog */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-primary" />
              Saved Mindmaps History
            </DialogTitle>
            <DialogDescription>
              Reopen, switch layouts, expand branches, or export any previously generated concept map.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search saved mindmaps..."
                className="pl-8"
              />
            </div>

            {filteredHistory.length === 0 ? (
              <div className="rounded-xl border border-dashed border-glass-border p-8 text-center text-sm text-muted-foreground">
                No saved mindmaps yet. Generate your first mindmap above!
              </div>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {filteredHistory.map((item) => {
                  const isCurrent = activeMindmap?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      className={cn(
                        "rounded-xl border p-3.5 flex items-center justify-between gap-3 transition-colors",
                        isCurrent
                          ? "border-primary/55 bg-primary/10"
                          : "border-glass-border bg-card/60 hover:border-primary/35",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => loadSavedMindmap(item)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-foreground truncate">
                            {item.title}
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            {item.graph.nodes.length} nodes
                          </Badge>
                          <Badge variant="secondary" className="text-[10px] capitalize">
                            {item.layout}
                          </Badge>
                          {item.subjectName && (
                            <Badge variant="default" className="text-[10px]">
                              {item.subjectName}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1 truncate">
                          Updated {formatDate(item.updatedAt)}
                          {item.model ? ` • ${item.model}` : ""}
                        </p>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant={isCurrent ? "default" : "outline"}
                          onClick={() => loadSavedMindmap(item)}
                        >
                          {isCurrent ? "Active" : "Open"}
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDeleteSaved(item.id)}
                          aria-label={`Delete ${item.title}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Mermaid Export Modal */}
      <Dialog open={mermaidOpen} onOpenChange={setMermaidOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4 text-primary" />
              Export Mermaid Diagram
            </DialogTitle>
            <DialogDescription>
              Copy or download Mermaid code for Notion, GitHub, Obsidian, or Markdown docs.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <SegmentedControl
                value={mermaidStyle}
                onChange={setMermaidStyle}
                options={[
                  { value: "flowchart", label: "Flowchart TD (with Cross-Links)" },
                  { value: "mindmap", label: "Mermaid Mindmap" },
                ]}
              />

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    copyText("mermaid-full", mermaidPreview, "Mermaid diagram")
                  }
                  className="gap-1.5"
                >
                  {copiedKey === "mermaid-full" ? (
                    <Check className="h-3.5 w-3.5 text-success" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>Copy</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const slug = (graph?.title || "mindmap")
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, "-")
                      .replace(/^-|-$/g, "");
                    downloadFile(
                      `${slug}.mmd`,
                      mermaidPreview,
                      "text/plain;charset=utf-8",
                    );
                    toast.success("Downloaded .mmd file");
                  }}
                  className="gap-1.5"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download .mmd</span>
                </Button>
              </div>
            </div>

            <Textarea
              readOnly
              value={mermaidPreview}
              className="font-mono text-xs min-h-[280px] bg-[#070914]"
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

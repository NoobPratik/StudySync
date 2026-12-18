"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { safeReadJsonResponse } from "@/lib/sse-client";
import type { Subject } from "./types";

interface PyqUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subjects: Subject[];
  defaultSubjectId?: string;
  onSaved?: (samplePaperId?: string) => Promise<void> | void;
}

export function PyqUploadDialog({
  open,
  onOpenChange,
  subjects,
  defaultSubjectId = "NONE",
  onSaved,
}: PyqUploadDialogProps) {
  const pyqFileRef = useRef<HTMLInputElement>(null);
  const [pyqTitle, setPyqTitle] = useState("");
  const [pyqSubjectOverride, setPyqSubjectOverride] = useState<string | null>(
    null,
  );
  const [pyqFile, setPyqFile] = useState<File | null>(null);
  const [pyqText, setPyqText] = useState("");
  const [savingPyq, setSavingPyq] = useState(false);

  const pyqSubjectId = pyqSubjectOverride ?? (defaultSubjectId || "NONE");

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setPyqSubjectOverride(null);
    }
    onOpenChange(nextOpen);
  }

  async function saveSamplePaper(e: React.FormEvent) {
    e.preventDefault();
    if (!pyqFile && !pyqText.trim()) {
      toast.error("Upload a PYQ file or paste sample paper text");
      return;
    }
    setSavingPyq(true);
    try {
      const fd = new FormData();
      fd.append("title", pyqTitle.trim());
      fd.append("subjectId", pyqSubjectId);
      if (pyqFile) fd.append("file", pyqFile);
      else fd.append("text", pyqText);

      const res = await fetch("/api/sample-papers", {
        method: "POST",
        body: fd,
      });
      const json = await safeReadJsonResponse<{
        samplePaper?: { id: string };
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(json.error || "Upload failed");
      toast.success("Sample / PYQ Paper saved!");
      handleOpenChange(false);
      setPyqTitle("");
      setPyqFile(null);
      setPyqText("");
      await onSaved?.(json.samplePaper?.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save PYQ");
    } finally {
      setSavingPyq(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upload Sample / PYQ Question Paper</DialogTitle>
          <DialogDescription>
            AI uses this paper&apos;s sections, mark distribution, and style to
            craft realistic mock exams and extract reusable question patterns.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={saveSamplePaper} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Title</Label>
            <Input
              placeholder="e.g., Dec 2025 End-Sem Paper"
              value={pyqTitle}
              onChange={(e) => setPyqTitle(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Subject</Label>
            <Select value={pyqSubjectId} onValueChange={setPyqSubjectOverride}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">All / General</SelectItem>
                {subjects.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => pyqFileRef.current?.click()}
            >
              <Upload className="h-4 w-4" />
              {pyqFile ? pyqFile.name : "Choose PDF / DOCX / TXT"}
            </Button>
            <input
              ref={pyqFileRef}
              type="file"
              accept=".pdf,.docx,.pptx,.txt,.md"
              className="hidden"
              onChange={(e) => setPyqFile(e.target.files?.[0] || null)}
            />
          </div>

          {!pyqFile && (
            <div className="space-y-1.5">
              <Label>Or paste sample paper text</Label>
              <Textarea
                rows={5}
                placeholder="Part A (5x2=10M): 1. Define... Part B (4x10=40M): ..."
                value={pyqText}
                onChange={(e) => setPyqText(e.target.value)}
              />
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="glow" disabled={savingPyq}>
              {savingPyq ? "Saving..." : "Save PYQ Paper"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

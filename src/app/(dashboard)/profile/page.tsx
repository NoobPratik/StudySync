"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  User,
  GraduationCap,
  Save,
  Plus,
  Trash2,
  Loader2,
  Camera,
  Archive,
  Sparkles,
  BadgeCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DateInputDDMMYYYY } from "@/components/ui/date-input";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";

interface CustomFieldRow {
  label: string;
  value: string;
}

export default function ProfilePage() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [institution, setInstitution] = useState("");
  const [program, setProgram] = useState("");
  const [branch, setBranch] = useState("");
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [section, setSection] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [usn, setUsn] = useState("");
  const [semesterEndDate, setSemesterEndDate] = useState("");
  const [customFields, setCustomFields] = useState<CustomFieldRow[]>([]);

  useEffect(() => {
    let active = true;
    fetch("/api/profile")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json) return;
        setName(json.user?.name || "");
        setEmail(json.user?.email || "");
        setImage(json.user?.image || null);
        const p = json.profile;
        if (p) {
          setInstitution(p.institution || "");
          setProgram(p.program || "");
          setBranch(p.branch || "");
          setYear(p.year || "");
          setSemester(p.semester || "");
          setSection(p.section || "");
          setRollNo(p.rollNo || "");
          setUsn(p.usn || "");
          setSemesterEndDate(p.semesterEndDate ? p.semesterEndDate.slice(0, 10) : "");
          setCustomFields(Array.isArray(p.customFields) ? p.customFields : []);
        }
      })
      .catch(() => {
        if (active) toast.error("Failed to load profile");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Name cannot be empty");
      return;
    }
    setSaving(true);
    try {
      const cleanedCustom = customFields
        .map((c) => ({ label: c.label.trim(), value: c.value.trim() }))
        .filter((c) => c.label.length > 0);

      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          institution: institution.trim() || null,
          program: program.trim() || null,
          branch: branch.trim() || null,
          year: year.trim() || null,
          semester: semester.trim() || null,
          section: section.trim() || null,
          rollNo: rollNo.trim() || null,
          usn: usn.trim() || null,
          semesterEndDate: semesterEndDate || null,
          customFields: cleanedCustom,
        }),
      });
      if (!res.ok) throw new Error();
      setCustomFields(cleanedCustom);
      toast.success("Student profile saved!");
      router.refresh();
    } catch {
      toast.error("Failed to save profile");
    } finally {
      setSaving(false);
    }
  }

  async function compressAndSaveAvatar(file: File) {
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (PNG, JPG, WEBP)");
      return;
    }
    setUploadingAvatar(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Could not read image"));
        reader.onload = () => {
          const img = new window.Image();
          img.onerror = () => reject(new Error("Invalid image"));
          img.onload = () => {
            const size = 256;
            const canvas = document.createElement("canvas");
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              reject(new Error("Canvas unavailable"));
              return;
            }
            const minSide = Math.min(img.width, img.height);
            const sx = (img.width - minSide) / 2;
            const sy = (img.height - minSide) / 2;
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
            resolve(canvas.toDataURL("image/jpeg", 0.85));
          };
          img.src = String(reader.result);
        };
        reader.readAsDataURL(file);
      });

      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: dataUrl }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to save avatar");
      }
      setImage(dataUrl);
      toast.success("Profile picture updated!");
      router.refresh();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update profile picture",
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function removeAvatar() {
    setUploadingAvatar(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: null }),
      });
      if (!res.ok) throw new Error();
      setImage(null);
      toast.success("Profile picture removed");
      router.refresh();
    } catch {
      toast.error("Failed to remove photo");
    } finally {
      setUploadingAvatar(false);
    }
  }

  function addCustomField() {
    setCustomFields((prev) => [...prev, { label: "", value: "" }]);
  }

  function updateCustomField(index: number, key: "label" | "value", val: string) {
    setCustomFields((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [key]: val } : item)),
    );
  }

  function removeCustomField(index: number) {
    setCustomFields((prev) => prev.filter((_, idx) => idx !== index));
  }

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-14 w-72 rounded-xl shimmer" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 h-72 rounded-2xl shimmer" />
          <div className="lg:col-span-8 h-96 rounded-2xl shimmer" />
        </div>
      </div>
    );
  }

  const initials = (name || "ST")
    .split(" ")
    .filter(Boolean)
    .map((p) => p[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={User}
        eyebrow="Academic Identity"
        accentColor="violet"
        title={
          <>
            Student <span className="gradient-text">Profile</span>
          </>
        }
        description="Canonical student identity used in PDF submission headers, AI answers, and exam countdown pacing."
        secondaryAction={
          <Button variant="outline" size="sm" asChild className="h-9 border-white/10">
            <Link href="/semesters">
              <Archive className="h-3.5 w-3.5 text-primary" />
              Semesters &amp; Packs
            </Link>
          </Button>
        }
        primaryAction={
          <Button
            type="button"
            variant="glow"
            size="sm"
            className="h-9"
            disabled={saving}
            onClick={handleSave}
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {saving ? "Saving..." : "Save Profile"}
          </Button>
        }
      />

      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Avatar & Live Student Header Card Preview */}
        <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
          <div className="studio-shell p-5 space-y-5">
            <div className="flex items-center gap-4">
              <div className="relative group shrink-0">
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={image}
                    alt={name || "Avatar"}
                    className="h-20 w-20 rounded-2xl object-cover border border-white/15"
                  />
                ) : (
                  <div className="h-20 w-20 rounded-2xl bg-gradient-to-br from-primary/35 to-indigo-500/35 border border-primary/40 flex items-center justify-center text-xl font-bold text-foreground">
                    {initials}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={uploadingAvatar}
                  className="absolute -bottom-1.5 -right-1.5 h-7 w-7 rounded-full bg-primary text-primary-foreground border border-background flex items-center justify-center shadow cursor-pointer hover:brightness-110"
                  title="Upload photo"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) compressAndSaveAvatar(f);
                    e.target.value = "";
                  }}
                />
              </div>

              <div className="min-w-0">
                <h2 className="text-base font-semibold text-foreground truncate">
                  {name || "Your Name"}
                </h2>
                <p className="text-xs text-muted-foreground truncate">{email}</p>
                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                  >
                    Change photo
                  </button>
                  {image && (
                    <>
                      <span className="text-white/20">·</span>
                      <button
                        type="button"
                        onClick={removeAvatar}
                        className="text-[11px] text-muted-foreground hover:text-rose-400 cursor-pointer"
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Live PDF / AI Header Card Preview */}
            <div className="rounded-xl border border-glass-border bg-muted/35 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                <span className="inline-flex items-center gap-1 text-accent">
                  <BadgeCheck className="h-3.5 w-3.5 text-primary" />
                  Export Header Preview
                </span>
                <Sparkles className="h-3 w-3 text-primary" />
              </div>

              <div className="space-y-1 text-xs pt-1 border-t border-white/[0.06]">
                <p className="font-semibold text-foreground">
                  {name || "Student Name"}
                  {usn || rollNo ? ` · ${usn || rollNo}` : ""}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {[program, branch, semester && `Sem ${semester}`, section && `Sec ${section}`]
                    .filter(Boolean)
                    .join(" · ") || "Program · Branch · Semester"}
                </p>
                {institution && (
                  <p className="text-[11px] text-muted-foreground/80 truncate">
                    {institution}
                  </p>
                )}
              </div>
            </div>
          </div>
        </aside>

        {/* Right Column: Academic Matrix & Custom Metadata */}
        <div className="lg:col-span-8 space-y-5">
          {/* Core Identity Matrix */}
          <section className="studio-shell p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-white/[0.06]">
              <GraduationCap className="h-4 w-4 text-primary" />
              <h2 className="text-sm font-semibold">Core Academic Credentials</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="prof-name" className="text-xs text-muted-foreground">
                  Full Name *
                </Label>
                <Input
                  id="prof-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="bg-input/70 border-glass-border"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-inst" className="text-xs text-muted-foreground">
                  University / College
                </Label>
                <Input
                  id="prof-inst"
                  placeholder="e.g., RV University"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  className="bg-input/70 border-glass-border"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-prog" className="text-xs text-muted-foreground">
                  Degree / Program
                </Label>
                <Input
                  id="prof-prog"
                  placeholder="e.g., B.Tech CSE"
                  value={program}
                  onChange={(e) => setProgram(e.target.value)}
                  className="bg-input/70 border-glass-border"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-branch" className="text-xs text-muted-foreground">
                  Branch / Specialization
                </Label>
                <Input
                  id="prof-branch"
                  placeholder="e.g., Computer Science"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="bg-input/70 border-glass-border"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="space-y-1.5">
                <Label htmlFor="prof-year" className="text-xs text-muted-foreground">
                  Year
                </Label>
                <Input
                  id="prof-year"
                  placeholder="e.g., 1st Year"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="bg-input/70 border-glass-border"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-sem" className="text-xs text-muted-foreground">
                  Semester
                </Label>
                <Input
                  id="prof-sem"
                  placeholder="e.g., Sem 2"
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="bg-input/70 border-glass-border"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-sec" className="text-xs text-muted-foreground">
                  Section / Batch
                </Label>
                <Input
                  id="prof-sec"
                  placeholder="e.g., C"
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  className="bg-input/70 border-glass-border"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-roll" className="text-xs text-muted-foreground">
                  Roll Number
                </Label>
                <Input
                  id="prof-roll"
                  placeholder="e.g., 42"
                  value={rollNo}
                  onChange={(e) => setRollNo(e.target.value)}
                  className="bg-input/70 border-glass-border"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <Label htmlFor="prof-usn" className="text-xs text-muted-foreground">
                  USN / Student ID
                </Label>
                <Input
                  id="prof-usn"
                  placeholder="e.g., 1RVU25CSE042"
                  value={usn}
                  onChange={(e) => setUsn(e.target.value)}
                  className="bg-input/70 border-glass-border font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-end" className="text-xs text-muted-foreground">
                  Semester Target Date (DD-MM-YYYY)
                </Label>
                <DateInputDDMMYYYY
                  id="prof-end"
                  value={semesterEndDate}
                  onChange={setSemesterEndDate}
                />
              </div>
            </div>
          </section>

          {/* Custom AI Context Key-Value Pairs */}
          <section className="studio-shell p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
              <div>
                <h2 className="text-sm font-semibold">Custom Document Fields</h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Extra cover-sheet metadata (e.g., Lab Batch, Faculty Advisor, Project Guide).
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs border-white/10"
                onClick={addCustomField}
                disabled={customFields.length >= 15}
              >
                <Plus className="h-3.5 w-3.5" /> Add Field
              </Button>
            </div>

            {customFields.length === 0 ? (
              <p className="text-xs text-muted-foreground py-3">
                No custom fields added yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {customFields.map((field, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <Input
                      placeholder="Label (e.g., Lab Batch)"
                      value={field.label}
                      onChange={(e) =>
                        updateCustomField(idx, "label", e.target.value)
                      }
                      className="col-span-5 h-9 text-xs bg-input/70 border-glass-border"
                    />
                    <Input
                      placeholder="Value (e.g., B2)"
                      value={field.value}
                      onChange={(e) =>
                        updateCustomField(idx, "value", e.target.value)
                      }
                      className="col-span-6 h-9 text-xs bg-input/70 border-glass-border"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="col-span-1 h-9 w-9 text-muted-foreground hover:text-rose-400"
                      onClick={() => removeCustomField(idx)}
                      title="Remove field"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-3">
              <Badge variant="outline" className="text-[10px]">
                {customFields.length} / 15 custom fields
              </Badge>
              <Button type="submit" variant="glow" size="sm" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" /> Save Profile Changes
                  </>
                )}
              </Button>
            </div>
          </section>
        </div>
      </form>
    </div>
  );
}

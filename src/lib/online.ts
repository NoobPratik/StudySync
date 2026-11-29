export interface AvailabilitySlot {
  day: string; // Mon | Tue | Wed | Thu | Fri | Sat | Sun
  start: string; // "HH:mm"
  end: string; // "HH:mm"
}

export interface HydratedOnlineProfile {
  userId: string;
  onlineEnabled: boolean;
  showOnLeaderboard: boolean;
  allowP2PMatch: boolean;
  allowLfg: boolean;
  displayName: string;
  gender: string;
  preferredLanguages: string[];
  spokenLanguages: string[];
  codingLanguages: string[];
  skills: string[];
  strongSubjects: string[];
  weakSubjects: string[];
  availabilitySlots: AvailabilitySlot[];
  timezone: string;
  bio: string;
  contactHandle: string;
}

export function safeJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((x) => String(x || "").trim())
      .filter(Boolean);
  } catch {
    return raw
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  }
}

export function safeAvailabilitySlots(
  raw: string | null | undefined,
): AvailabilitySlot[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is AvailabilitySlot =>
          Boolean(x) &&
          typeof x.day === "string" &&
          typeof x.start === "string" &&
          typeof x.end === "string",
      )
      .map((x) => ({
        day: x.day.trim().slice(0, 3),
        start: x.start.trim(),
        end: x.end.trim(),
      }));
  } catch {
    return [];
  }
}

function toMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return -1;
  return Number(m[1]) * 60 + Number(m[2]);
}

function fromMinutes(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function findOverlappingSlots(
  slotsA: AvailabilitySlot[],
  slotsB: AvailabilitySlot[],
): string[] {
  const overlaps: string[] = [];
  for (const a of slotsA) {
    const aStart = toMinutes(a.start);
    const aEnd = toMinutes(a.end);
    if (aStart < 0 || aEnd <= aStart) continue;
    for (const b of slotsB) {
      if (a.day.toLowerCase() !== b.day.toLowerCase()) continue;
      const bStart = toMinutes(b.start);
      const bEnd = toMinutes(b.end);
      if (bStart < 0 || bEnd <= bStart) continue;
      const s = Math.max(aStart, bStart);
      const e = Math.min(aEnd, bEnd);
      if (e - s >= 20) {
        overlaps.push(`${a.day} ${fromMinutes(s)}-${fromMinutes(e)}`);
      }
    }
  }
  return Array.from(new Set(overlaps));
}

export function normSubjectToken(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function subjectsMatch(a: string, b: string): boolean {
  const na = normSubjectToken(a);
  const nb = normSubjectToken(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 3 && nb.includes(na)) return true;
  if (nb.length >= 3 && na.includes(nb)) return true;
  const tokA = new Set(na.split(" ").filter((w) => w.length >= 2));
  const tokB = new Set(nb.split(" ").filter((w) => w.length >= 2));
  for (const t of tokA) {
    if (tokB.has(t) && t.length >= 4) return true;
  }
  return false;
}

export function computePeerMatch(
  me: {
    strongSubjects: string[];
    weakSubjects: string[];
    availabilitySlots: AvailabilitySlot[];
    preferredLanguages: string[];
    branch?: string | null;
    semester?: string | null;
  },
  peer: {
    strongSubjects: string[];
    weakSubjects: string[];
    availabilitySlots: AvailabilitySlot[];
    preferredLanguages: string[];
    branch?: string | null;
    semester?: string | null;
  },
) {
  // What peer can teach me (peer.strong ∩ me.weak)
  const peerCanTeachMe: string[] = [];
  for (const ps of peer.strongSubjects) {
    if (me.weakSubjects.some((mw) => subjectsMatch(ps, mw))) {
      peerCanTeachMe.push(ps);
    }
  }

  // What I can teach peer (me.strong ∩ peer.weak)
  const iCanTeachPeer: string[] = [];
  for (const ms of me.strongSubjects) {
    if (peer.weakSubjects.some((pw) => subjectsMatch(ms, pw))) {
      iCanTeachPeer.push(ms);
    }
  }

  const slotOverlaps = findOverlappingSlots(
    me.availabilitySlots,
    peer.availabilitySlots,
  );
  const sharedLanguages = me.preferredLanguages.filter((l) =>
    peer.preferredLanguages.some((pl) => pl.toLowerCase() === l.toLowerCase()),
  );

  const isMutualSwap = peerCanTeachMe.length > 0 && iCanTeachPeer.length > 0;
  let score = 0;
  if (isMutualSwap) score += 55;
  score += Math.min(20, peerCanTeachMe.length * 14);
  score += Math.min(15, iCanTeachPeer.length * 10);
  score += Math.min(18, slotOverlaps.length * 9);
  score += Math.min(6, sharedLanguages.length * 3);
  if (me.branch && peer.branch && me.branch.toLowerCase() === peer.branch.toLowerCase()) {
    score += 4;
  }
  if (me.semester && peer.semester && me.semester.toLowerCase() === peer.semester.toLowerCase()) {
    score += 3;
  }

  return {
    score: Math.min(100, score),
    isMutualSwap,
    peerCanTeachMe,
    iCanTeachPeer,
    slotOverlaps,
    sharedLanguages,
  };
}

export function hydrateOnlineProfile(
  record: {
    userId: string;
    onlineEnabled: boolean;
    showOnLeaderboard: boolean;
    allowP2PMatch: boolean;
    allowLfg: boolean;
    displayName: string | null;
    gender: string | null;
    preferredLanguages: string | null;
    spokenLanguages?: string | null;
    codingLanguages?: string | null;
    skills: string | null;
    strongSubjects: string | null;
    weakSubjects: string | null;
    availabilitySlots: string | null;
    timezone: string;
    bio: string | null;
    contactHandle: string | null;
  } | null | undefined,
  fallbackName: string,
  userId: string,
): HydratedOnlineProfile {
  const spoken = safeJsonStringArray(record?.spokenLanguages);
  const coding = safeJsonStringArray(record?.codingLanguages);
  const legacy = safeJsonStringArray(record?.preferredLanguages);
  return {
    userId,
    onlineEnabled: Boolean(record?.onlineEnabled),
    showOnLeaderboard: record ? Boolean(record.showOnLeaderboard) : true,
    allowP2PMatch: record ? Boolean(record.allowP2PMatch) : true,
    allowLfg: record ? Boolean(record.allowLfg) : true,
    displayName: record?.displayName?.trim() || fallbackName,
    gender: record?.gender || "",
    preferredLanguages:
      legacy.length > 0 ? legacy : Array.from(new Set([...spoken, ...coding])),
    spokenLanguages: spoken.length > 0 ? spoken : legacy,
    codingLanguages: coding,
    skills: safeJsonStringArray(record?.skills),
    strongSubjects: safeJsonStringArray(record?.strongSubjects),
    weakSubjects: safeJsonStringArray(record?.weakSubjects),
    availabilitySlots: safeAvailabilitySlots(record?.availabilitySlots),
    timezone: record?.timezone || "Asia/Kolkata",
    bio: record?.bio || "",
    contactHandle: record?.contactHandle || "",
  };
}

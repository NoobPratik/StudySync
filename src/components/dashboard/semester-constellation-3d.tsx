"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Canvas, useFrame } from "@react-three/fiber";
import { Edges, Float, Line, OrbitControls, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import { ArrowUpRight, Box, Eye, EyeOff } from "lucide-react";
import { useThemeCustomizer } from "@/components/theme-customizer";
import { cn } from "@/lib/utils";

export interface ConstellationSubject {
  id: string;
  name: string;
  code: string | null;
  color: string;
  totalTopics: number;
  completedTopics: number;
  percentage: number;
}

function SubjectOrbitNode({
  subject,
  position,
  selected,
  onSelect,
}: {
  subject: ConstellationSubject;
  position: [number, number, number];
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const ref = useRef<THREE.Group>(null);
  const [hovered, setHovered] = useState(false);
  const baseScale = 0.24 + (subject.percentage / 100) * 0.16;
  const target = selected ? 1.32 : hovered ? 1.2 : 1;

  useFrame((_, delta) => {
    if (!ref.current) return;
    const s = THREE.MathUtils.lerp(ref.current.scale.x, target, delta * 8);
    ref.current.scale.setScalar(s);
  });

  const linePoints = useMemo<[number, number, number][]>(
    () => [[0, 0, 0], position],
    [position],
  );

  return (
    <group>
      <Line
        points={linePoints}
        color={subject.color || "#22d3ee"}
        transparent
        opacity={selected || hovered ? 0.85 : 0.28}
        lineWidth={selected || hovered ? 1.8 : 1}
      />
      <group
        ref={ref}
        position={position}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = "auto";
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(subject.id);
        }}
      >
        <Float speed={2} floatIntensity={0.25} rotationIntensity={0.3}>
          <mesh>
            <dodecahedronGeometry args={[baseScale, 0]} />
            <meshStandardMaterial
              color={subject.color || "#22d3ee"}
              emissive={subject.color || "#22d3ee"}
              emissiveIntensity={selected ? 0.65 : hovered ? 0.45 : 0.25}
              roughness={0.25}
              metalness={0.65}
            />
            <Edges scale={1.03} color="#ffffff" />
          </mesh>
        </Float>
      </group>
    </group>
  );
}

function ConstellationScene({
  subjects,
  selectedId,
  onSelect,
  overallProgress,
  reduced,
}: {
  subjects: ConstellationSubject[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  overallProgress: number;
  reduced: boolean;
}) {
  const coreRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  const positions = useMemo<[number, number, number][]>(() => {
    const count = Math.max(1, subjects.length);
    return subjects.map((_, i) => {
      const angle = (i / count) * Math.PI * 2;
      const radius = 1.95 + (i % 2) * 0.32;
      return [
        Math.cos(angle) * radius,
        Math.sin(angle * 2) * 0.55,
        Math.sin(angle) * radius * 0.85,
      ];
    });
  }, [subjects]);

  useFrame((_, delta) => {
    if (reduced) return;
    if (coreRef.current) {
      coreRef.current.rotation.y += delta * 0.28;
      coreRef.current.rotation.x += delta * 0.12;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z -= delta * 0.2;
    }
  });

  return (
    <>
      <ambientLight intensity={0.65} />
      <directionalLight position={[4, 5, 4]} intensity={1.3} color="#ffffff" />
      <pointLight position={[-4, -3, 3]} intensity={0.9} color="#22d3ee" />

      <mesh ref={coreRef}>
        <icosahedronGeometry args={[0.52 + (overallProgress / 100) * 0.15, 1]} />
        <meshStandardMaterial
          color="#22d3ee"
          emissive="#818cf8"
          emissiveIntensity={0.45}
          roughness={0.2}
          metalness={0.85}
          wireframe
        />
      </mesh>

      <mesh ref={ringRef} rotation={[Math.PI / 2.4, 0.2, 0]}>
        <torusGeometry args={[1.45, 0.014, 12, 80]} />
        <meshStandardMaterial
          color="#818cf8"
          emissive="#818cf8"
          emissiveIntensity={0.5}
        />
      </mesh>

      {subjects.map((sub, i) => (
        <SubjectOrbitNode
          key={sub.id}
          subject={sub}
          position={positions[i]}
          selected={sub.id === selectedId}
          onSelect={onSelect}
        />
      ))}

      {!reduced && (
        <Sparkles count={35} scale={5.5} size={1.3} speed={0.25} color="#67e8f9" />
      )}

      <OrbitControls
        enableZoom={false}
        enablePan={false}
        autoRotate={!reduced}
        autoRotateSpeed={0.5}
      />
    </>
  );
}

export function SemesterConstellation3D({
  subjects,
  overallProgress,
}: {
  subjects: ConstellationSubject[];
  overallProgress: number;
}) {
  const { prefs } = useThemeCustomizer();
  const [mounted, setMounted] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(
    subjects[0]?.id ?? null,
  );

  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  if (subjects.length === 0 || !prefs.threeD) {
    return null;
  }

  const activeSubject =
    subjects.find((s) => s.id === selectedId) ?? subjects[0];

  return (
    <section className="spatial-card overflow-hidden">
      <div className="px-5 py-3 border-b border-border/70 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Box className="h-4 w-4 text-primary shrink-0" />
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            3D Subject Constellation
          </h2>
          <span className="hidden sm:inline-flex text-[11px] font-mono text-muted-foreground">
            · drag or click a node
          </span>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-glass-border bg-card/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
        >
          {collapsed ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
          {collapsed ? "Show 3D" : "Hide"}
        </button>
      </div>

      {!collapsed && (
        <div className="grid grid-cols-1 md:grid-cols-12 items-center">
          <div className="md:col-span-7 h-[220px] sm:h-[250px] relative">
            {mounted && (
              <Canvas
                camera={{ position: [0, 0.5, 4.7], fov: 44 }}
                dpr={[1, 1.5]}
                gl={{ alpha: true, antialias: true }}
              >
                <ConstellationScene
                  subjects={subjects}
                  selectedId={activeSubject?.id ?? null}
                  onSelect={setSelectedId}
                  overallProgress={overallProgress}
                  reduced={prefs.motion === "reduced"}
                />
              </Canvas>
            )}
          </div>

          <div className="md:col-span-5 p-4 sm:p-5 border-t md:border-t-0 md:border-l border-border/70 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {subjects.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-all cursor-pointer",
                    activeSubject?.id === s.id
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-glass-border bg-card/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: s.color }}
                  />
                  {s.code || s.name.slice(0, 14)}
                </button>
              ))}
            </div>

            {activeSubject && (
              <div className="rounded-xl border border-glass-border bg-background/60 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {activeSubject.name}
                  </p>
                  <span className="font-mono text-xs font-bold text-primary">
                    {activeSubject.percentage}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${activeSubject.percentage}%`,
                      backgroundColor: activeSubject.color || "var(--ss-primary)",
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="tabular-nums">
                    {activeSubject.completedTopics} / {activeSubject.totalTopics} topics
                  </span>
                  <Link
                    href={`/progress?subject=${encodeURIComponent(activeSubject.id)}`}
                    className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
                  >
                    Open syllabus
                    <ArrowUpRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

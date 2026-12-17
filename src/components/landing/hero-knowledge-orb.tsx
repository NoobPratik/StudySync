"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import {
  Edges,
  Float,
  Line,
  MeshDistortMaterial,
  OrbitControls,
  RoundedBox,
  Sparkles,
} from "@react-three/drei";
import * as THREE from "three";
import { useThemeCustomizer } from "@/components/theme-customizer";

export interface OrbNodeInfo {
  id: string;
  label: string;
  metric: string;
  detail: string;
  position: [number, number, number];
}

export const ORB_NODES: OrbNodeInfo[] = [
  {
    id: "tutor",
    label: "AI Tutor",
    metric: "Ollama · OpenAI · Gemini",
    detail: "Context-aware derivations, note citations & exact math checks.",
    position: [2.45, 1.15, 0.45],
  },
  {
    id: "calendar",
    label: "Smart Calendar",
    metric: "Week · Day · Month",
    detail: "Recurring lectures, labs, breaks & live NOW laser indicator.",
    position: [-2.5, 0.95, 0.65],
  },
  {
    id: "notes",
    label: "Notes Vault",
    metric: "PDF · PPTX · DOCX",
    detail: "Auto-categorized subject vaults with multi-file topic extraction.",
    position: [2.15, -1.25, -0.75],
  },
  {
    id: "cards",
    label: "3D Flashcards",
    metric: "Spaced Repetition",
    detail: "Interactive 3D depth-stack decks with KaTeX formula rendering.",
    position: [-2.25, -1.15, -0.6],
  },
  {
    id: "deadlines",
    label: "Deadline Radar",
    metric: "WhatsApp + PDF AI",
    detail: "Drop class chats or syllabi to extract dates into your timeline.",
    position: [0.35, 2.25, -0.85],
  },
  {
    id: "focus",
    label: "Focus Engine",
    metric: "Pomodoro + Pacing",
    detail: "Custom focus cycles synced directly to syllabus topics/day.",
    position: [-0.4, -2.2, 0.8],
  },
];

function getThemeColors(theme: string, accent: string) {
  const accentMap: Record<string, { primary: string; secondary: string }> = {
    cyan: { primary: "#22d3ee", secondary: "#38bdf8" },
    violet: { primary: "#8b5cf6", secondary: "#c084fc" },
    emerald: { primary: "#10b981", secondary: "#34d399" },
    amber: { primary: "#f59e0b", secondary: "#fb923c" },
    rose: { primary: "#f43f5e", secondary: "#fb7185" },
  };
  if (accent !== "auto" && accentMap[accent]) {
    return {
      ...accentMap[accent],
      card: theme === "paper" ? "#ffffff" : "#0e1222",
      edge: theme === "paper" ? "#1e293b" : "#94a3b8",
      bg: theme === "paper" ? "#eef2ff" : "#05050a",
      isLight: theme === "paper",
    };
  }
  switch (theme) {
    case "solaris":
      return {
        primary: "#f59e0b",
        secondary: "#fb7185",
        card: "#171310",
        edge: "#fde68a",
        bg: "#080706",
        isLight: false,
      };
    case "cybermint":
      return {
        primary: "#34d399",
        secondary: "#38bdf8",
        card: "#0d1a17",
        edge: "#a7f3d0",
        bg: "#040908",
        isLight: false,
      };
    case "paper":
      return {
        primary: "#2563eb",
        secondary: "#0ea5e9",
        card: "#ffffff",
        edge: "#1e293b",
        bg: "#eef2ff",
        isLight: true,
      };
    default:
      return {
        primary: "#22d3ee",
        secondary: "#818cf8",
        card: "#0e1222",
        edge: "#cbd5e1",
        bg: "#05050a",
        isLight: false,
      };
  }
}

function NeuralCoreMesh({
  primary,
  secondary,
  reduced,
}: {
  primary: string;
  secondary: string;
  reduced: boolean;
}) {
  const outerRef = useRef<THREE.Mesh>(null);
  const ringARef = useRef<THREE.Mesh>(null);
  const ringBRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }, delta) => {
    if (reduced) return;
    const t = clock.getElapsedTime();
    if (outerRef.current) {
      outerRef.current.rotation.y += delta * 0.22;
      outerRef.current.rotation.x = Math.sin(t * 0.4) * 0.2;
    }
    if (ringARef.current) {
      ringARef.current.rotation.z += delta * 0.28;
      ringARef.current.rotation.x = 1.08 + Math.sin(t * 0.35) * 0.12;
    }
    if (ringBRef.current) {
      ringBRef.current.rotation.z -= delta * 0.19;
      ringBRef.current.rotation.y = 0.65 + Math.cos(t * 0.3) * 0.15;
    }
  });

  return (
    <group>
      {/* Distorted iridescent inner energy core */}
      <mesh>
        <icosahedronGeometry args={[0.92, 4]} />
        <MeshDistortMaterial
          color={primary}
          emissive={primary}
          emissiveIntensity={0.45}
          roughness={0.18}
          metalness={0.82}
          distort={reduced ? 0 : 0.32}
          speed={reduced ? 0 : 2.1}
        />
      </mesh>

      {/* Outer geodesic wireframe lattice */}
      <mesh ref={outerRef}>
        <icosahedronGeometry args={[1.38, 1]} />
        <meshStandardMaterial
          color={secondary}
          wireframe
          transparent
          opacity={0.42}
        />
      </mesh>

      {/* Orbital gyro rings */}
      <mesh ref={ringARef} rotation={[1.08, 0.2, 0]}>
        <torusGeometry args={[1.88, 0.022, 16, 120]} />
        <meshStandardMaterial
          color={primary}
          emissive={primary}
          emissiveIntensity={0.75}
          roughness={0.2}
          metalness={0.9}
        />
      </mesh>
      <mesh ref={ringBRef} rotation={[0.42, 0.65, 0.4]}>
        <torusGeometry args={[2.22, 0.016, 16, 120]} />
        <meshStandardMaterial
          color={secondary}
          emissive={secondary}
          emissiveIntensity={0.65}
          roughness={0.2}
          metalness={0.9}
        />
      </mesh>
    </group>
  );
}

function AcademicNode({
  node,
  active,
  primary,
  secondary,
  cardColor,
  edgeColor,
  onSelect,
}: {
  node: OrbNodeInfo;
  active: boolean;
  primary: string;
  secondary: string;
  cardColor: string;
  edgeColor: string;
  onSelect: (id: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const groupRef = useRef<THREE.Group>(null);
  const targetScale = active ? 1.24 : hovered ? 1.15 : 1;

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const s = THREE.MathUtils.lerp(groupRef.current.scale.x, targetScale, delta * 8);
    groupRef.current.scale.setScalar(s);
  });

  const linePoints = useMemo<[number, number, number][]>(
    () => [[0, 0, 0], node.position],
    [node.position],
  );

  return (
    <group>
      <Line
        points={linePoints}
        color={active || hovered ? primary : secondary}
        transparent
        opacity={active || hovered ? 0.72 : 0.22}
        lineWidth={active || hovered ? 1.6 : 0.9}
      />
      <group
        ref={groupRef}
        position={node.position}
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
          onSelect(node.id);
        }}
      >
        <Float speed={2.2} rotationIntensity={0.35} floatIntensity={0.35}>
          <RoundedBox args={[0.78, 0.5, 0.12]} radius={0.07} smoothness={4}>
            <meshStandardMaterial
              color={active ? primary : cardColor}
              emissive={active || hovered ? primary : secondary}
              emissiveIntensity={active ? 0.45 : hovered ? 0.28 : 0.08}
              roughness={0.28}
              metalness={0.65}
            />
            <Edges
              scale={1.01}
              threshold={18}
              color={active ? primary : edgeColor}
            />
          </RoundedBox>
          <mesh position={[0, 0.12, 0.07]}>
            <boxGeometry args={[0.48, 0.045, 0.02]} />
            <meshStandardMaterial
              color={active ? "#ffffff" : primary}
              emissive={primary}
              emissiveIntensity={0.9}
            />
          </mesh>
          <mesh position={[-0.08, -0.05, 0.07]}>
            <boxGeometry args={[0.32, 0.03, 0.02]} />
            <meshStandardMaterial color={edgeColor} roughness={0.6} />
          </mesh>
        </Float>
      </group>
    </group>
  );
}

function SceneRig({
  activeId,
  onSelect,
  colors,
  reduced,
}: {
  activeId: string;
  onSelect: (id: string) => void;
  colors: ReturnType<typeof getThemeColors>;
  reduced: boolean;
}) {
  const rigRef = useRef<THREE.Group>(null);
  const pointer = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.current.x = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.current.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  useFrame(({ clock }, delta) => {
    if (!rigRef.current || reduced) return;
    const t = clock.getElapsedTime();
    const targetY = pointer.current.x * 0.25 + Math.sin(t * 0.2) * 0.18;
    const targetX = pointer.current.y * 0.16;
    rigRef.current.rotation.y = THREE.MathUtils.lerp(
      rigRef.current.rotation.y,
      targetY,
      delta * 2.5,
    );
    rigRef.current.rotation.x = THREE.MathUtils.lerp(
      rigRef.current.rotation.x,
      targetX,
      delta * 2.5,
    );
  });

  return (
    <>
      <ambientLight intensity={colors.isLight ? 0.95 : 0.45} />
      <directionalLight position={[6, 6, 5]} intensity={1.35} color={colors.primary} />
      <pointLight position={[-5, -4, 4]} intensity={1.1} color={colors.secondary} />
      <pointLight position={[0, 4, -4]} intensity={0.7} color="#ffffff" />

      <group ref={rigRef}>
        <NeuralCoreMesh
          primary={colors.primary}
          secondary={colors.secondary}
          reduced={reduced}
        />
        {ORB_NODES.map((node) => (
          <AcademicNode
            key={node.id}
            node={node}
            active={node.id === activeId}
            primary={colors.primary}
            secondary={colors.secondary}
            cardColor={colors.card}
            edgeColor={colors.edge}
            onSelect={onSelect}
          />
        ))}
      </group>

      {!reduced && (
        <Sparkles
          count={65}
          scale={7.5}
          size={1.6}
          speed={0.35}
          opacity={0.55}
          color={colors.primary}
        />
      )}

      <OrbitControls
        enableZoom={false}
        enablePan={false}
        autoRotate={!reduced}
        autoRotateSpeed={0.55}
        minPolarAngle={Math.PI / 3}
        maxPolarAngle={(Math.PI * 2) / 3}
      />
    </>
  );
}

export function HeroKnowledgeOrb({
  activeId,
  onSelect,
}: {
  activeId: string;
  onSelect: (id: string) => void;
}) {
  const { prefs } = useThemeCustomizer();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const colors = useMemo(
    () => getThemeColors(prefs.theme, prefs.accent),
    [prefs.theme, prefs.accent],
  );
  const reduced = prefs.motion === "reduced";

  if (!mounted || !prefs.threeD) {
    return (
      <div className="relative flex h-full w-full items-center justify-center">
        <div
          className="h-64 w-64 rounded-full border border-primary/40 flex items-center justify-center relative"
          style={{
            background:
              "radial-gradient(circle at center, color-mix(in srgb, var(--ss-primary) 26%, transparent), transparent 72%)",
          }}
        >
          <div className="h-44 w-44 rounded-full border border-secondary/40 animate-pulse flex items-center justify-center">
            <div className="h-24 w-24 rounded-2xl rotate-12 border border-primary bg-primary/20 shadow-[0_0_40px_var(--ss-glow)]" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full select-none">
      <Canvas
        camera={{ position: [0, 0.15, 6.8], fov: 44 }}
        dpr={[1, 1.75]}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      >
        <SceneRig
          activeId={activeId}
          onSelect={onSelect}
          colors={colors}
          reduced={reduced}
        />
      </Canvas>
    </div>
  );
}

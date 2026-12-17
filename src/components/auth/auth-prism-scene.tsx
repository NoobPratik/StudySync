"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import {
  Edges,
  Float,
  MeshDistortMaterial,
  OrbitControls,
  Sparkles,
} from "@react-three/drei";
import type * as THREE from "three";
import { useThemeCustomizer } from "@/components/theme-customizer";

function PrismRig({
  primary,
  secondary,
  reduced,
}: {
  primary: string;
  secondary: string;
  reduced: boolean;
}) {
  const crystalRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    if (reduced) return;
    if (crystalRef.current) {
      crystalRef.current.rotation.y += delta * 0.32;
      crystalRef.current.rotation.x += delta * 0.14;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z -= delta * 0.25;
    }
  });

  return (
    <>
      <ambientLight intensity={0.55} />
      <directionalLight position={[4, 5, 4]} intensity={1.4} color={primary} />
      <pointLight position={[-4, -3, 3]} intensity={1.0} color={secondary} />

      <Float speed={1.8} rotationIntensity={0.4} floatIntensity={0.5}>
        <mesh ref={crystalRef}>
          <octahedronGeometry args={[1.35, 0]} />
          <MeshDistortMaterial
            color={primary}
            emissive={primary}
            emissiveIntensity={0.35}
            roughness={0.18}
            metalness={0.85}
            distort={reduced ? 0 : 0.16}
            speed={reduced ? 0 : 1.5}
          />
          <Edges scale={1.03} color="#ffffff" />
        </mesh>
      </Float>

      <mesh ref={ringRef} rotation={[1.15, 0.3, 0]}>
        <torusGeometry args={[2.05, 0.024, 16, 100]} />
        <meshStandardMaterial
          color={secondary}
          emissive={secondary}
          emissiveIntensity={0.7}
          roughness={0.2}
          metalness={0.9}
        />
      </mesh>

      {!reduced && (
        <Sparkles count={45} scale={6} size={1.5} speed={0.3} color={primary} />
      )}
      <OrbitControls enableZoom={false} enablePan={false} autoRotate={!reduced} autoRotateSpeed={0.7} />
    </>
  );
}

export function AuthPrismScene() {
  const { prefs } = useThemeCustomizer();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const palette = useMemo(() => {
    if (prefs.theme === "solaris") return { primary: "#f59e0b", secondary: "#fb7185" };
    if (prefs.theme === "cybermint") return { primary: "#34d399", secondary: "#38bdf8" };
    if (prefs.theme === "paper") return { primary: "#2563eb", secondary: "#0ea5e9" };
    return { primary: "#22d3ee", secondary: "#818cf8" };
  }, [prefs.theme]);

  if (!mounted || !prefs.threeD) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div className="h-44 w-44 rotate-45 rounded-3xl border border-primary/50 bg-primary/15 shadow-[0_0_50px_var(--ss-glow)]" />
      </div>
    );
  }

  return (
    <Canvas camera={{ position: [0, 0, 5.2], fov: 44 }} dpr={[1, 1.5]} gl={{ alpha: true, antialias: true }}>
      <PrismRig
        primary={palette.primary}
        secondary={palette.secondary}
        reduced={prefs.motion === "reduced"}
      />
    </Canvas>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { MeshDistortMaterial } from "@react-three/drei";
import type * as THREE from "three";
import { useThemeCustomizer } from "@/components/theme-customizer";

function BreathingSphere({
  color,
  running,
  reduced,
}: {
  color: string;
  running: boolean;
  reduced: boolean;
}) {
  const meshRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }, delta) => {
    if (!meshRef.current || reduced) return;
    const t = clock.getElapsedTime();
    const speed = running ? 1.5 : 0.65;
    const breath = 1 + Math.sin(t * speed) * (running ? 0.065 : 0.025);
    meshRef.current.scale.setScalar(breath);
    meshRef.current.rotation.y += delta * (running ? 0.35 : 0.12);
    meshRef.current.rotation.x += delta * 0.08;
  });

  return (
    <>
      <ambientLight intensity={0.6} />
      <directionalLight position={[4, 4, 4]} intensity={1.3} color={color} />
      <pointLight position={[-3, -3, 3]} intensity={0.8} color="#ffffff" />
      <mesh ref={meshRef}>
        <icosahedronGeometry args={[1.25, 5]} />
        <MeshDistortMaterial
          color={color}
          emissive={color}
          emissiveIntensity={running ? 0.55 : 0.25}
          roughness={0.22}
          metalness={0.78}
          distort={reduced ? 0 : running ? 0.34 : 0.15}
          speed={reduced ? 0 : running ? 2.4 : 1.0}
          transparent
          opacity={0.34}
        />
      </mesh>
    </>
  );
}

export function FocusOrb3D({
  mode,
  running,
}: {
  mode: "FOCUS" | "SHORT_BREAK" | "LONG_BREAK";
  running: boolean;
}) {
  const { prefs } = useThemeCustomizer();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const color = useMemo(() => {
    if (mode === "SHORT_BREAK") return "#34d399";
    if (mode === "LONG_BREAK") return "#38bdf8";
    if (prefs.theme === "solaris") return "#f59e0b";
    if (prefs.theme === "cybermint") return "#34d399";
    if (prefs.theme === "paper") return "#2563eb";
    return "#22d3ee";
  }, [mode, prefs.theme]);

  if (!mounted || !prefs.threeD) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-3 rounded-full overflow-hidden opacity-80"
    >
      <Canvas
        camera={{ position: [0, 0, 3.8], fov: 42 }}
        dpr={[1, 1.5]}
        gl={{ alpha: true, antialias: true }}
      >
        <BreathingSphere
          color={color}
          running={running}
          reduced={prefs.motion === "reduced"}
        />
      </Canvas>
    </div>
  );
}

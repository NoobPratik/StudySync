"use client";

import { useEffect, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Float, OrbitControls, Stars } from "@react-three/drei";
import * as THREE from "three";

/* ─── Floating knowledge cards orbiting the hero ─────────────────────────── */

function KnowledgeCard({
  position,
  color,
  speed = 1,
  scale = 1,
}: {
  position: [number, number, number];
  color: string;
  speed?: number;
  scale?: number;
}) {
  const ref = useRef<THREE.Group>(null!);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    ref.current.position.y =
      position[1] + Math.sin(t * speed + position[0]) * 0.25;
    ref.current.rotation.z = Math.sin(t * speed * 0.5 + position[0]) * 0.1;
  });

  return (
    <group ref={ref} position={position} scale={scale}>
      <mesh>
        <boxGeometry args={[1.4, 0.9, 0.08]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={0.35}
          metalness={0.6}
          roughness={0.25}
        />
      </mesh>
      {/* glowing edge strip */}
      <mesh position={[0, 0.32, 0.05]}>
        <boxGeometry args={[1.1, 0.04, 0.02]} />
        <meshStandardMaterial
          color="#ffffff"
          emissive={color}
          emissiveIntensity={1.2}
        />
      </mesh>
    </group>
  );
}

/* ─── Central rotating torus knot — the "neural core" ───────────────────── */

function NeuralCore() {
  const ref = useRef<THREE.Mesh>(null!);
  useFrame((_, delta) => {
    ref.current.rotation.x += delta * 0.25;
    ref.current.rotation.y += delta * 0.4;
  });
  return (
    <mesh ref={ref}>
      <torusKnotGeometry args={[1.1, 0.32, 180, 24]} />
      <meshStandardMaterial
        color="#7C3AED"
        emissive="#4C1D95"
        emissiveIntensity={0.4}
        metalness={0.8}
        roughness={0.2}
        wireframe
      />
    </mesh>
  );
}

/* ─── Particle field ─────────────────────────────────────────────────────── */

function Particles() {
  const ref = useRef<THREE.Points>(null!);

  useEffect(() => {
    const count = 600;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 20;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 12;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 10;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    if (ref.current) {
      ref.current.geometry = geo;
    }
  }, []);

  useFrame((_, delta) => {
    ref.current.rotation.y += delta * 0.03;
  });

  return (
    <points ref={ref}>
      <pointsMaterial
        size={0.035}
        color="#A78BFA"
        sizeAttenuation
        transparent
        opacity={0.8}
      />
    </points>
  );
}

/* ─── Hero 3D scene ──────────────────────────────────────────────────────── */

export default function HeroScene() {
  return (
    <div className="absolute inset-0 -z-10">
      <Canvas
        camera={{ position: [0, 0, 6], fov: 50 }}
        dpr={[1, 1.5]}
        gl={{ antialias: true, alpha: true }}
      >
        <color attach="background" args={["#0A0A1A"]} />
        <fog attach="fog" args={["#0A0A1A", 6, 14]} />

        <ambientLight intensity={0.4} />
        <directionalLight
          position={[5, 5, 5]}
          intensity={1.2}
          color="#A78BFA"
        />
        <pointLight
          position={[-4, -2, 3]}
          intensity={0.8}
          color="#6366F1"
        />

        <Float speed={2} rotationIntensity={0.4} floatIntensity={0.6}>
          <NeuralCore />
        </Float>

        <KnowledgeCard position={[-3.2, 1.2, -1]} color="#7C3AED" />
        <KnowledgeCard
          position={[3.4, -0.8, -1.5]}
          color="#6366F1"
          speed={1.3}
        />
        <KnowledgeCard
          position={[-2.8, -1.5, -2]}
          color="#A78BFA"
          speed={0.8}
          scale={0.8}
        />
        <KnowledgeCard
          position={[3, 1.6, -2.2]}
          color="#8B5CF6"
          speed={1.1}
          scale={0.9}
        />

        <Particles />
        <Stars
          radius={30}
          depth={20}
          count={800}
          factor={2}
          saturation={0}
          fade
          speed={0.5}
        />

        <OrbitControls
          enableZoom={false}
          enablePan={false}
          autoRotate
          autoRotateSpeed={0.6}
          minPolarAngle={Math.PI / 2.4}
          maxPolarAngle={Math.PI / 1.8}
        />
      </Canvas>
    </div>
  );
}
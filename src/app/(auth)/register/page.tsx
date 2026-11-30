import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { isGoogleOAuthConfigured } from "@/lib/auth";
import { RegisterClient } from "@/components/auth/register-client";

export const metadata: Metadata = {
  title: "Create Account",
  description:
    "Create a free StudySync account to manage timetables, notes, flashcards, and deadlines.",
};

async function DynamicRegister() {
  await connection();
  return <RegisterClient googleEnabled={isGoogleOAuthConfigured()} />;
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={<div className="glass-card p-8 h-[520px] shimmer rounded-xl" />}
    >
      <DynamicRegister />
    </Suspense>
  );
}

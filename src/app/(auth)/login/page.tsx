import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { isGoogleOAuthConfigured } from "@/lib/auth";
import { LoginClient } from "@/components/auth/login-client";

export const metadata: Metadata = {
  title: "Sign In",
  description: "Sign in to your StudySync academic workspace.",
};

async function DynamicLogin() {
  await connection();
  return <LoginClient googleEnabled={isGoogleOAuthConfigured()} />;
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={<div className="glass-card p-8 h-[420px] shimmer rounded-xl" />}
    >
      <DynamicLogin />
    </Suspense>
  );
}

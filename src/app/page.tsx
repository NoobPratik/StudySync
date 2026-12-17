import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { LandingShowcase } from "@/components/landing/landing-showcase";

async function HomeGate() {
  const session = await getSession();
  if (session?.user) {
    redirect("/dashboard");
  }
  return <LandingShowcase />;
}

export default function LandingPage() {
  return (
    <Suspense fallback={<LandingShowcase />}>
      <HomeGate />
    </Suspense>
  );
}

"use client";

import { Toaster as SonnerToaster } from "sonner";
import { PwaRegistrar } from "./pwa-registrar";
import { ThemeCustomizerProvider } from "./theme-customizer";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeCustomizerProvider>
      <PwaRegistrar />
      {children}
      <SonnerToaster
        position="bottom-right"
        toastOptions={{
          className: "spatial-card",
          duration: 4000,
        }}
      />
    </ThemeCustomizerProvider>
  );
}

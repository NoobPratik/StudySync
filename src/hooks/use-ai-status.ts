"use client";

import { useEffect, useState } from "react";

export interface AiClientStatus {
  aiEnabled: boolean;
  debugMode: boolean;
  loaded: boolean;
}

export function useAiStatus(): AiClientStatus {
  const [status, setStatus] = useState<AiClientStatus>({
    aiEnabled: true,
    debugMode: false,
    loaded: false,
  });

  useEffect(() => {
    let active = true;
    const load = () => {
      fetch("/api/ai/config")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active) return;
          if (d?.config) {
            setStatus({
              aiEnabled: d.config.aiEnabled !== false,
              debugMode: Boolean(d.config.debugMode),
              loaded: true,
            });
          } else {
            setStatus((prev) => ({ ...prev, loaded: true }));
          }
        })
        .catch(() => {
          if (active) setStatus((prev) => ({ ...prev, loaded: true }));
        });
    };

    load();
    window.addEventListener("ai-config-updated", load);
    return () => {
      active = false;
      window.removeEventListener("ai-config-updated", load);
    };
  }, []);

  return status;
}

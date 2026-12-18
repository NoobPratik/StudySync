import "server-only";

export function createKeepaliveSseResponse(
  signal: AbortSignal | undefined,
  run: (helpers: {
    sendEvent: (event: string, data: unknown) => void;
    sendProgress: (message: string) => void;
  }) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      const sendEvent = (event: string, data: unknown) => {
        safeEnqueue(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      const sendProgress = (message: string) => {
        sendEvent("progress", { message });
      };

      const heartbeat = setInterval(() => {
        safeEnqueue(": keepalive\n\n");
      }, 8000);

      const onAbort = () => {
        closed = true;
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          // Ignore already closed stream
        }
      };

      signal?.addEventListener("abort", onAbort, { once: true });

      (async () => {
        try {
          await run({ sendEvent, sendProgress });
        } catch (err) {
          if (!signal?.aborted) {
            sendEvent("error", {
              error:
                err instanceof Error ? err.message : "Streaming request failed",
            });
          }
        } finally {
          clearInterval(heartbeat);
          signal?.removeEventListener("abort", onAbort);
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // Ignore already closed stream
            }
          }
        }
      })();
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function safeReadJsonResponse<T = Record<string, unknown>>(
  res: Response,
): Promise<T> {
  const raw = await res.text();
  const trimmed = raw.trim();
  const contentType = String(res.headers.get("content-type") || "").toLowerCase();

  if (
    trimmed.startsWith("<!DOCTYPE") ||
    trimmed.startsWith("<html") ||
    trimmed.startsWith("<HTML") ||
    (trimmed.startsWith("<") && !contentType.includes("application/json"))
  ) {
    const titleMatch = trimmed.match(/<title[^>]*>([^<]+)<\/title>/i);
    const title = titleMatch?.[1]?.trim();
    if (res.status === 524 || res.status === 504 || /524|504|timeout/i.test(title || "")) {
      throw new Error(
        `Request timed out at proxy (HTTP ${res.status}${title ? `: ${title}` : ""}). Try again with streaming enabled or a faster/smaller model.`,
      );
    }
    throw new Error(
      `Server returned an HTML error page instead of JSON (HTTP ${res.status}${title ? ` — ${title}` : ""}).`,
    );
  }

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`Request failed with HTTP ${res.status} (empty response)`);
    }
    return {} as T;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(
      `Invalid JSON response (HTTP ${res.status}): ${trimmed.slice(0, 140)}`,
    );
  }
}

export async function readSseStream<
  TMeta = Record<string, unknown>,
  TDone = Record<string, unknown>,
>(
  res: Response,
  handlers: {
    onMeta?: (data: TMeta) => void;
    onThinking?: (text: string) => void;
    onToken?: (text: string) => void;
    onDone?: (data: TDone) => void;
    onError?: (message: string) => void;
    onEvent?: (eventName: string, data: Record<string, unknown>) => void;
  },
): Promise<void> {
  if (!res.body) {
    throw new Error("Streaming response body missing");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() || "";

    for (const frame of frames) {
      let eventName = "message";
      let dataStr = "";
      for (const line of frame.split(/\r?\n/)) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataStr += line.slice(5).trim();
        }
      }
      if (!dataStr) continue;

      try {
        const parsed = JSON.parse(dataStr);
        if (eventName === "meta") handlers.onMeta?.(parsed as TMeta);
        else if (eventName === "thinking") handlers.onThinking?.(parsed.text || "");
        else if (eventName === "token") handlers.onToken?.(parsed.text || "");
        else if (eventName === "done") handlers.onDone?.(parsed as TDone);
        else if (eventName === "error") {
          const msg = parsed.error || "Stream failed";
          handlers.onError?.(msg);
          throw new Error(msg);
        } else {
          handlers.onEvent?.(eventName, parsed as Record<string, unknown>);
        }
      } catch (e) {
        if (eventName === "error") throw e;
      }
    }
  }
}

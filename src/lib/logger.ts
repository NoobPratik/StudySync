export type LogLevel = "info" | "warn" | "error";

interface LogPayload {
  ts: string;
  level: LogLevel;
  scope: string;
  event: string;
  [key: string]: unknown;
}

function serializeValue(val: unknown): unknown {
  if (val instanceof Error) {
    return {
      name: val.name,
      message: val.message,
      ...(val.stack ? { stack: val.stack.split("\n").slice(0, 6).join("\n") } : {}),
    };
  }
  if (typeof val === "string" && val.length > 600) {
    return `${val.slice(0, 600)}...[truncated ${val.length - 600} chars]`;
  }
  return val;
}

function emit(
  level: LogLevel,
  scope: string,
  event: string,
  meta?: Record<string, unknown>,
): void {
  const payload: LogPayload = {
    ts: new Date().toISOString(),
    level,
    scope,
    event,
  };
  if (meta) {
    for (const [k, v] of Object.entries(meta)) {
      if (v !== undefined) payload[k] = serializeValue(v);
    }
  }
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function logInfo(
  scope: string,
  event: string,
  meta?: Record<string, unknown>,
): void {
  emit("info", scope, event, meta);
}

export function logWarn(
  scope: string,
  event: string,
  meta?: Record<string, unknown>,
): void {
  emit("warn", scope, event, meta);
}

export function logError(
  scope: string,
  event: string,
  meta?: Record<string, unknown>,
): void {
  emit("error", scope, event, meta);
}

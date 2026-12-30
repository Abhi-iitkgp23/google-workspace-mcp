export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const REDACT_KEYS = new Set([
  "access_token",
  "accessToken",
  "refresh_token",
  "refreshToken",
  "authorization",
  "Authorization",
  "client_secret",
  "clientSecret",
  "client_id",
  "code",
  "id_token",
  "idToken",
  "body",
  "html",
  "text",
  "raw",
  "content",
  "bcc",
]);

export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export function createLogger(options: {
  level?: LogLevel;
  stream?: "stderr" | "stdout";
  sink?: (line: string) => void;
}): Logger {
  const min = LEVEL_ORDER[options.level ?? "info"];
  const write =
    options.sink ??
    ((line: string) => {
      if (options.stream === "stdout") {
        process.stdout.write(`${line}\n`);
        return;
      }
      process.stderr.write(`${line}\n`);
    });

  const log = (level: LogLevel, message: string, fields?: Record<string, unknown>) => {
    if (LEVEL_ORDER[level] < min) {
      return;
    }
    const payload = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...(fields ? (redact(fields) as Record<string, unknown>) : {}),
    };
    write(JSON.stringify(payload));
  };

  return {
    debug: (message, fields) => log("debug", message, fields),
    info: (message, fields) => log("info", message, fields),
    warn: (message, fields) => log("warn", message, fields),
    error: (message, fields) => log("error", message, fields),
  };
}

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redact(item));
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (REDACT_KEYS.has(key) || /token|secret|password|authorization/i.test(key)) {
        output[key] = "[REDACTED]";
      } else {
        output[key] = redact(nested);
      }
    }
    return output;
  }
  if (typeof value === "string" && looksLikeSecret(value)) {
    return "[REDACTED]";
  }
  return value;
}

export function maskEmail(value: string): string {
  const [local, domain] = value.split("@");
  if (!local || !domain) {
    return "***";
  }
  return `${local.slice(0, 1)}***@${domain}`;
}

function looksLikeSecret(value: string): boolean {
  return (
    /^Bearer\s+/i.test(value) ||
    /^ya29\./.test(value) ||
    /^1\/\//.test(value) ||
    (value.length > 80 && /^[A-Za-z0-9_\-./+=]+$/.test(value))
  );
}

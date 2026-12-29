export function reportError(error: unknown, context: Record<string, unknown> = {}) {
  console.error("[Breifly AI] error", error, context);
}

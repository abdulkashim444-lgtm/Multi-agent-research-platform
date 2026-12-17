/** Deterministic checks that do not depend on a model. */
import type { JsonSchema } from "./types";

const QUOTES: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-" };

function norm(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[‘’“”–—]/g, (c) => QUOTES[c] ?? c)
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** A quote counts only when it is at least 20 characters and appears on the fetched page. */
export function quoteInPage(quote: string, page: string): boolean {
  return quote.length >= 20 && norm(page).includes(norm(quote));
}

/** Returns a problem description, or null when `value` matches `schema`. */
export function schemaProblem(schema: JsonSchema, value: unknown, path = "result"): string | null {
  switch (schema.type) {
    case "string":
      if (typeof value !== "string") return `${path} must be a string`;
      if (schema.enum && !schema.enum.includes(value)) return `${path} must be one of ${schema.enum.join(", ")}`;
      return null;
    case "integer":
      return Number.isInteger(value) ? null : `${path} must be an integer`;
    case "array": {
      if (!Array.isArray(value)) return `${path} must be an array`;
      for (let i = 0; i < value.length; i++) {
        const p = schemaProblem(schema.items, value[i], `${path}[${i}]`);
        if (p) return p;
      }
      return null;
    }
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) return `${path} must be an object`;
      const rec = value as Record<string, unknown>;
      for (const key of schema.required) {
        if (!(key in rec)) return `${path}.${key} is missing`;
        const child = schema.properties[key];
        const p = child ? schemaProblem(child, rec[key], `${path}.${key}`) : null;
        if (p) return p;
      }
      return null;
    }
  }
}

/**
 * Normalize a Supabase project URL from env vars.
 *
 * People commonly paste the REST endpoint (`https://<ref>.supabase.co/rest/v1/`)
 * or, by mistake, an API key into the URL variable. `createClient` throws on
 * anything that is not a valid HTTP(S) URL, which used to crash the whole
 * guest page into the error boundary. Return null for anything unusable so
 * callers can degrade gracefully (guest mode + honest banner) instead.
 */
export function normalizeSupabaseUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;
  // Strip a pasted REST/Auth endpoint suffix back to the project origin.
  value = value.replace(/\/(rest|auth)\/v1\/?$/i, "");
  value = value.replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (!parsed.hostname.includes(".")) return null;
  return parsed.origin;
}

import { describe, expect, it } from "vitest";
import { normalizeSupabaseUrl } from "./url";

describe("normalizeSupabaseUrl", () => {
  it("accepts a plain project URL", () => {
    expect(normalizeSupabaseUrl("https://abc123.supabase.co")).toBe(
      "https://abc123.supabase.co",
    );
  });

  it("strips a pasted /rest/v1/ suffix", () => {
    expect(normalizeSupabaseUrl("https://abc123.supabase.co/rest/v1/")).toBe(
      "https://abc123.supabase.co",
    );
  });

  it("returns null when an API key was pasted into the URL variable", () => {
    expect(normalizeSupabaseUrl("sb_publishable_examplekey123")).toBeNull();
  });

  it("returns null for empty or garbage values", () => {
    expect(normalizeSupabaseUrl(undefined)).toBeNull();
    expect(normalizeSupabaseUrl("")).toBeNull();
    expect(normalizeSupabaseUrl("not a url")).toBeNull();
  });
});

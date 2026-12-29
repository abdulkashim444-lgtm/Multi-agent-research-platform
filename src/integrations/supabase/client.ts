import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { normalizeSupabaseUrl } from './url';

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith('sb_publishable_') || value.startsWith('sb_secret_');
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }
    if (isNewSupabaseApiKey(supabaseKey) && headers.get('Authorization') === `Bearer ${supabaseKey}`) {
      headers.delete('Authorization');
    }
    headers.set('apikey', supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

const SUPABASE_URL = normalizeSupabaseUrl(
  import.meta.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
);
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;

/** True only when Supabase env vars are present. UI uses this to show an honest banner instead of crashing. */
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

function createSupabaseClient() {
  return createClient<Database>(SUPABASE_URL!, SUPABASE_PUBLISHABLE_KEY!, {
    global: { fetch: createSupabaseFetch(SUPABASE_PUBLISHABLE_KEY!) },
    auth: { persistSession: true, autoRefreshToken: true },
  });
}

type Client = ReturnType<typeof createSupabaseClient>;

/**
 * No-op stand-in used when Supabase env vars are missing (e.g. fresh Vercel
 * deploy before keys are added). The guest UI must still render; auth calls
 * resolve as "no session" / a clear error instead of throwing and crashing
 * the whole page into the error boundary.
 */
function createUnconfiguredClient(): Client {
  const notConfigured = {
    name: 'AuthNotConfigured',
    message: 'Login is not configured yet. Add the Supabase environment variables to enable sign-in.',
    status: 0,
  };
  const stub = {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: notConfigured }),
      onAuthStateChange: () => ({
        data: { subscription: { id: 'unconfigured', callback: () => {}, unsubscribe: () => {} } },
      }),
      signOut: async () => ({ error: null }),
      signUp: async () => ({ data: { user: null, session: null }, error: notConfigured }),
      signInWithPassword: async () => ({ data: { user: null, session: null }, error: notConfigured }),
      signInWithOAuth: async () => ({ data: { provider: 'google', url: null }, error: notConfigured }),
    },
  };
  return stub as unknown as Client;
}

let _supabase: Client | undefined;

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";
export const supabase = new Proxy({} as Client, {
  get(_, prop, receiver) {
    if (!_supabase) {
      _supabase = isSupabaseConfigured ? createSupabaseClient() : createUnconfiguredClient();
    }
    return Reflect.get(_supabase, prop, receiver);
  },
});

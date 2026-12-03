import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { runtimeConfig } from "@/lib/runtime-config";
import { secureSessionStorage } from "@/lib/secure-session-storage";

export const supabase = createClient<Database>(
  runtimeConfig.supabaseUrl,
  runtimeConfig.supabasePublishableKey,
  {
    auth: {
      storage: secureSessionStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  },
);

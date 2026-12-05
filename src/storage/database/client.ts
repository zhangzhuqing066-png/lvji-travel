import { getLocalClient } from "./local-client";
import { getSupabaseClient } from "./supabase-client";

export function getDatabaseClient() {
  return process.env.LVJI_DATABASE === "sqlite" ? getLocalClient() : getSupabaseClient();
}

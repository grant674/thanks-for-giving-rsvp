import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (client) return client;
  const url = Netlify.env.get("SUPABASE_URL");
  // Secret (service) key. Accepts either variable name.
  const key = Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY") || Netlify.env.get("Supabase_API");
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or Supabase_API) must be set");
  client = createClient(url, key, { auth: { persistSession: false } });
  return client;
}

export type Rsvp = {
  id: string;
  attending: boolean;
  first_name: string;
  last_name: string;
  title: string | null;
  organization: string | null;
  email: string;
  phone: string | null;
  entree: string | null;
  dietary: string | null;
  guest_name: string | null;
  guest_title_org: string | null;
  guest_entree: string | null;
  guest_dietary: string | null;
  notes: string | null;
  manage_token: string;
  created_at: string;
};

// Waitlist without a schema change: a waitlisted guest is stored as not attending, with this tag at the start of notes.
// Confirming a seat sets attending = true and removes the tag, so confirmed counts, entree totals and reminders
// (which all read attending) never include the waitlist.
export const WAITLIST_TAG = "[WAITLIST]";
export const isWaitlisted = (r: { attending: boolean; notes?: string | null }) => !r.attending && (r.notes || "").startsWith(WAITLIST_TAG);
export const cleanNotes = (notes: string | null | undefined) => (notes || "").replace(/^(\[WAITLIST\]\s*)+/i, "").trim() || null;

export type Invitee = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  title: string | null;
  organization: string | null;
  category: string | null;
  email: string | null;
};

export async function logEmail(row: { kind: string; to_email: string; rsvp_id?: string | null; subject?: string; provider_id?: string | null; status?: string; error?: string | null }) {
  await db().from("tfg_email_log").insert({ status: "sent", ...row });
}

export async function alreadySent(kind: string, email: string): Promise<boolean> {
  const { data } = await db().from("tfg_email_log").select("id").eq("kind", kind).eq("status", "sent").ilike("to_email", email).limit(1);
  return !!(data && data.length);
}

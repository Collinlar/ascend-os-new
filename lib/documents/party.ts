// What an issued document said about its customer (0212).
//
// Issued documents read the customer record live, so a corrected name would
// otherwise rewrite an invoice the customer already has. The first time a
// customer's details change, the database freezes the old ones for every
// document already issued to them (document_party_snapshot). Readers use the
// frozen details when there are some, and the live record otherwise. Before
// 0212 runs the table is missing and the live record is used, as before.

import { supabaseServer } from "@/lib/supabase";

export interface FrozenParty {
  display_name: string | null;
  phone_e164: string | null;
  email: string | null;
  organisation_name: string | null;
}

export async function frozenParty(documentId: string): Promise<FrozenParty | null> {
  const { data, error } = await supabaseServer()
    .from("document_party_snapshot")
    .select("display_name, phone_e164, email, organisation_name")
    .eq("document_id", documentId)
    .maybeSingle();
  if (error || !data) return null;
  return data as FrozenParty;
}

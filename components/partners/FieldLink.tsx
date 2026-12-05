import Link from "next/link";
import { supabaseServer } from "@/lib/supabase";

// A field partner who also runs a business finds their partner area from
// Home (round 7, F2). Nothing shows for anyone else.
export async function FieldLink({ personId }: { personId: string }) {
  const { data } = await supabaseServer().from("field_partner").select("agent_code").eq("person_id", personId).maybeSingle();
  if (!data) return null;
  return (
    <Link href="/field" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-semibold text-teal-700">
      Open your partner area ({data.agent_code as string})
    </Link>
  );
}

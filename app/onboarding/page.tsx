import type { Metadata } from "next";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { supabaseServer } from "@/lib/supabase";
import OnboardingFlow, { type Resume } from "./OnboardingFlow";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Start your business · AscendSME",
  description: "Set your business up on Ascend with your WhatsApp number. Free to start.",
};

// Somebody who already proved their WhatsApp number but never finished
// creating a business (Onboarding spec v1.0, section 4 and ONB-45). They
// used to be asked for the number and a fresh code all over again; now they
// pick up at the business details.
//
// Only for a person with no business at all. An owner or a teammate who
// lands here keeps the full flow, so nothing about a second business
// becomes easier by accident.
async function resumeFor(): Promise<Resume | null> {
  try {
    const personId = await currentPersonId();
    if (!personId) return null;
    if (await activeMembership(personId)) return null;
    const { data } = await supabaseServer()
      .from("person")
      .select("full_name, phone_e164")
      .eq("id", personId)
      .maybeSingle();
    const phone = (data?.phone_e164 as string | null) ?? "";
    return {
      fullName: ((data?.full_name as string | null) ?? "").trim(),
      // The last three digits are enough to recognise your own number.
      phoneHint: phone.length > 3 ? `ending ${phone.slice(-3)}` : "",
    };
  } catch {
    return null;
  }
}

export default async function OnboardingPage({ searchParams }: { searchParams?: { path?: string } }) {
  const resume = await resumeFor();
  return <OnboardingFlow path={searchParams?.path ?? null} resume={resume} />;
}

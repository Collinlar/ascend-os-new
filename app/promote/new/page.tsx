import { redirect } from "next/navigation";

// New campaign is now Create campaign in Growth (Growth spec v1.0, 4.1).
// The listing and where it came from carry over.
export default function NewCampaignRedirect({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const keep = new URLSearchParams();
  for (const k of ["listing", "from", "why"]) {
    const v = searchParams[k];
    if (typeof v === "string" && v.length <= 80) keep.set(k, v);
  }
  const q = keep.toString();
  redirect(`/growth/campaigns/new${q ? `?${q}` : ""}`);
}

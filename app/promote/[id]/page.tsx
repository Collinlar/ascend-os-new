import { notFound, redirect } from "next/navigation";

// A campaign's old address opens the same campaign in Growth (GRX-02).
export default function CampaignRedirect({ params }: { params: { id: string } }) {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  redirect(`/growth/campaigns/${params.id}`);
}

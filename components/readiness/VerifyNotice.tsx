import Link from "next/link";
import { loadOwnerVerification } from "@/lib/verification";

// One line on Readiness: whether Ascend has verified who runs the business,
// and the way to get verified (0229). Verified lifts Trust by 40; it never
// changes the Sustainability Score by itself.

export default async function VerifyNotice({ businessId }: { businessId: string }) {
  const v = await loadOwnerVerification(businessId).catch(() => null);
  if (!v || !v.ready) return null;
  const status = v.identity === "verified" ? "verified" : v.latest?.status === "submitted" ? "waiting" : v.latest?.status === "sent_back" ? "back" : "none";

  const copy = {
    verified: {
      title: v.registration === "verified" ? "Verified and registered" : "Verified by Ascend",
      body: "Lenders and customers see that Ascend has checked who runs this business.",
      action: "See your verification",
      tone: "border-teal-200 bg-teal-light",
    },
    waiting: {
      title: "We are checking your documents",
      body: "Ascend is checking them. You will see the answer here, and nothing else is needed from you.",
      action: "See what you sent",
      tone: "border-line bg-light-grey",
    },
    back: {
      title: "Your documents need one more look",
      body: v.latest?.reason ?? "Ascend could not verify them as they were.",
      action: "Send them again",
      tone: "border-gold bg-gold-light",
    },
    none: {
      title: "Get your business verified, free",
      body: "Send your Ghana Card and TIN once. A verified business gets 40 more Trust points, and a verified mark on its shop and documents.",
      action: "Verify my business",
      tone: "border-line bg-white",
    },
  }[status];

  return (
    <section className={`mt-8 border px-5 py-5 ${copy.tone}`} aria-labelledby="verify-h">
      <h2 id="verify-h" className="font-medium text-ink">{copy.title}</h2>
      <p className="mt-1 text-sm text-ink-muted">{copy.body}</p>
      <Link href="/settings/verification" className="tap mt-3 inline-flex min-h-[44px] items-center text-sm font-semibold text-teal-dark underline underline-offset-2">
        {copy.action}
      </Link>
    </section>
  );
}

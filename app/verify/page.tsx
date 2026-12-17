import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

// Typing an Agent ID instead of scanning it (round 7, F1).
export default function VerifyIndex({ searchParams }: { searchParams: { code?: string } }) {
  const code = (searchParams.code ?? "").trim().toUpperCase().replace(/^AG-?/, "AG-");
  if (/^AG-[A-HJ-NP-Z2-9]{5}$/.test(code)) redirect(`/verify/${code}`);
  return (
    <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-5">
      <h1 className="font-heading text-[22px] font-extrabold text-ink-heading">Check an Ascend partner</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-ink">Ask to see their Agent ID. It starts with AG- and is on their card and phone.</p>
      <form method="get" className="mt-4 flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-bold text-ink">Their Agent ID</span>
          <input name="code" defaultValue={searchParams.code ?? ""} autoCapitalize="characters" placeholder="AG-7K3PM" className="min-h-[48px] rounded-[12px] border border-neutral-300 bg-white px-3 font-mono text-[18px] uppercase text-ink focus:border-teal-700 focus:outline-none" />
        </label>
        {searchParams.code !== undefined && <p role="alert" className="text-[13.5px] text-danger-ink">That is not an Agent ID. It looks like AG- and five letters or numbers.</p>}
        <button type="submit" className="tap inline-flex min-h-[48px] items-center justify-center rounded-[12px] bg-teal-700 px-4 text-[15px] font-bold text-white hover:bg-teal-800">
          Check this partner
        </button>
      </form>
    </section>
  );
}

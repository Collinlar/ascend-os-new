import { Mark } from "@/components/brand/Mark";

// The public verify pages (round 7, F1): a merchant checks an Ascend field
// partner on the spot. No sign-in, nothing private, light enough for 3G.

export const metadata = { title: "Check an Ascend partner · AscendSME", robots: { index: false } };

export default function VerifyLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="mx-auto flex max-w-[480px] items-center gap-2 px-4 pt-5">
        <Mark size={28} />
        <span className="font-sans text-[16px] font-semibold text-ink-heading">AscendSME</span>
      </header>
      <main className="mx-auto max-w-[480px] px-4 pb-12 pt-4">{children}</main>
    </div>
  );
}

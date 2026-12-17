import { Mark } from "@/components/brand/Mark";

// The partner area (round 7, F2): for Ascend field partners on their phone.

export const metadata = { title: "Partner area · AscendSME", robots: { index: false } };

export default function FieldLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="mx-auto flex max-w-[560px] items-center gap-2 px-4 pt-5">
        <Mark size={28} />
        <span className="font-sans text-[16px] font-semibold text-ink-heading">AscendSME</span>
        <span className="ml-1 text-[13px] text-neutral-500">Partner area</span>
      </header>
      <main className="mx-auto max-w-[560px] px-4 pb-12 pt-4">{children}</main>
    </div>
  );
}

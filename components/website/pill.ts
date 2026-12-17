// Website buttons (Landing Page v4 type and visual style): fully rounded
// pills, 50px tall, 24px side padding, Inter 500 at 15.5px. The compact
// size is 44px rather than the design's 42 so it still meets the touch
// target minimum.
//
// Five variants: white and glass sit on photos, dark ink and teal on the
// page, outline for a second action. Teal uses the deeper action teal
// because the brand teal carries white at only 2.9:1.

const base =
  "tap inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition-colors duration-300";

const size = {
  regular: "h-[50px] px-6 text-[15.5px]",
  compact: "h-11 px-5 text-[14.5px]",
};

const variant = {
  white: "bg-white text-site-ink hover:bg-site-soft",
  glass: "bg-white/15 text-white backdrop-blur-[8px] hover:bg-white/25",
  dark: "bg-site-ink text-white hover:bg-black",
  teal: "bg-site-action text-white hover:bg-site-action-hover",
  outline: "border border-site-ink/20 text-site-ink hover:border-site-ink/45",
};

export type PillVariant = keyof typeof variant;

export function pill(v: PillVariant, s: keyof typeof size = "regular"): string {
  return `${base} ${size[s]} ${variant[v]}`;
}

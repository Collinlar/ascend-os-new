import Link from "next/link";

// The views inside one Office destination (spec v1.0, 4.1): Tasks and
// Routines inside Work, Members and Attendance inside Team. Links, so each
// view has its own address and back returns to it.
export function SubNav({ items, label }: { items: Array<{ label: string; href: string; current: boolean }>; label: string }) {
  if (items.length < 2) return null;
  return (
    <nav aria-label={label} className="flex gap-1 rounded-full bg-neutral-100 p-1 self-start">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={i.current ? "page" : undefined}
          className={`tap flex min-h-[40px] items-center rounded-full px-4 text-[13px] font-semibold ${
            i.current ? "bg-white text-ink shadow-sm" : "text-neutral-600 hover:text-ink"
          }`}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

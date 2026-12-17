"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/http";

export default function DiscoverParticipation({
  businessId,
  products,
  services,
}: {
  businessId: string;
  products: boolean;
  services: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <form
      key={businessId}
      className="rounded-2xl bg-teal-50 p-5 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setSaving(true);
        const result = await callApi<{ ok: true }>("/api/discover/visibility", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ businessId, products: form.has("products"), services: form.has("services") }),
        });
        setSaving(false);
        setMessage(result.ok ? "Visibility saved." : result.error);
        if (result.ok) router.refresh();
      }}
    >
      <h2 className="font-sans text-lg font-semibold">Include on Discover</h2>
      <p>
        Choose which public offerings customers can find. Only eligible listings appear. Unchecking both removes your
        business from Discover and leaves your direct links active.
      </p>
      <div className="my-3 flex flex-wrap items-center gap-5">
        <label>
          <input type="checkbox" name="products" defaultChecked={products} /> Shop products
        </label>
        <label>
          <input type="checkbox" name="services" defaultChecked={services} /> Public services
        </label>
        <button disabled={saving} className="rounded-xl bg-teal px-4 py-3 font-bold text-white">
          {saving ? "Saving…" : "Save visibility"}
        </button>
      </div>
      <p role="status">{message}</p>
    </form>
  );
}

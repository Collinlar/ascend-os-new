import { redirect } from "next/navigation";

// The old "How documents look" address (Modules R2) now opens Appearance in
// Documents Settings (Documents spec v1.0, 3.1). Documents Plus and branding
// grants are read there exactly as before.

export default function DocumentLookMoved() {
  redirect("/documents/settings/appearance");
}

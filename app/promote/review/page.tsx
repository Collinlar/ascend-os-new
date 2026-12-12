import { redirect } from "next/navigation";

// Listing review and reports live in Growth's Visibility (Growth spec v1.0,
// sections 4.1 and 11).
export default function ReviewRedirect() {
  redirect("/growth/visibility#issues");
}

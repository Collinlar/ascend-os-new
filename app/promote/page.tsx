import { redirect } from "next/navigation";

// Promotions is now Growth (Growth spec v1.0, 4.1, GRX-01). Old links and
// bookmarks land on the Growth overview.
export default function PromoteRedirect() {
  redirect("/growth");
}

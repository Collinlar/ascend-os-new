import { redirect } from "next/navigation";

// Advanced reports had their own landing page and access-level tab. Reports
// is now one workspace by business area (Reports & Intelligence amendment):
// each report sits in its area's Business Insights panel. Old links land on
// Overview. Each report keeps its own page under /reports/advanced/[report].
export default function AdvancedReportsMoved() {
  redirect("/reports");
}

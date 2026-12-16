// available_slots checks conflicts, time off and provider eligibility. Its
// rows combine every branch. Match the exact start grid and buffered end
// against one published window for this branch (null means shared hours).
export interface Hours {
  membership_id: string;
  location_id: string | null;
  start_time: string;
  end_time: string;
  effective_from: string | null;
  effective_to: string | null;
}

export function fitsWindow(hours: Hours, location: string | null, start: string, attrs: Record<string, unknown>) {
  const instant = Date.parse(start);
  if (!Number.isFinite(instant) || !hours.start_time || !hours.end_time) return false;
  const day = new Date(instant).toISOString().slice(0, 10);
  if (hours.location_id && hours.location_id !== location) return false;
  if (hours.effective_from && day < hours.effective_from || hours.effective_to && day > hours.effective_to) return false;
  const from = Date.parse(`${day}T${hours.start_time}Z`);
  const until = Date.parse(`${day}T${hours.end_time}Z`);
  const step = Math.max(Number(attrs.slot_step_minutes ?? 30), 5) * 60000;
  const length = (Number(attrs.duration_minutes ?? 60) + Number(attrs.buffer_minutes ?? 0)) * 60000;
  return instant >= from && (instant - from) % step === 0 && instant + length <= until;
}

export const hoursFields = "membership_id, location_id, start_time, end_time, effective_from, effective_to, member:business_membership!inner(status)";

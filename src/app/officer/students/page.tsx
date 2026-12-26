import { Suspense } from "react";
import { StaffGate } from "@/components/officer/shell";
import StudentsView from "./students-view";

export default function Page() {
  return (
    <StaffGate>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <StudentsView />
      </Suspense>
    </StaffGate>
  );
}

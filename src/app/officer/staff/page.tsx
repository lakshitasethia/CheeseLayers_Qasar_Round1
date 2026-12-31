import { StaffGate } from "@/components/officer/shell";
import StaffView from "./staff-view";

export default function Page() {
  return (
    <StaffGate>
      <StaffView />
    </StaffGate>
  );
}

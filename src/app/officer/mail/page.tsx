import { StaffGate } from "@/components/officer/shell";
import MailView from "./mail-view";

export default function Page() {
  return (
    <StaffGate>
      <MailView />
    </StaffGate>
  );
}

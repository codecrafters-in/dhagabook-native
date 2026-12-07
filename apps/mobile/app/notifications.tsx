import { Empty, Screen } from "../lib/ui";

/** The backend has no notifications or WhatsApp event feed yet, so this is an honest empty state. */
export default function Notifications() {
  return (
    <Screen title="Alerts" back="/home">
      <Empty title="No alerts yet" hint="Payment, low stock and e-way bill alerts will show here once notifications are switched on. Low stock is already shown on Home." />
    </Screen>
  );
}

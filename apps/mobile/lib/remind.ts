import { Linking, Share } from "react-native";
import { whatsappLink } from "@dhagabook/shared";
import { reminderText } from "./forms";
import { rupees } from "./format";

export interface Dues { name: string; amount: number; phone?: string; ref?: string }

/** Combine several dues into one share message (one line per party, amounts added up). Pure. */
export function bulkReminderText(dues: Dues[]): string {
  const by = new Map<string, number>();
  for (const d of dues) by.set(d.name, (by.get(d.name) ?? 0) + d.amount);
  return `Payment reminders:\n${[...by].map(([n, a]) => `${n}: ${rupees(a)}`).join("\n")}`;
}

/** One party with a phone opens WhatsApp straight to them; several parties open the share sheet with the list. */
export async function sendReminders(dues: Dues[]): Promise<string | null> {
  const open = dues.filter((d) => d.amount > 0);
  if (open.length === 0) return "Nothing is pending for the selected rows.";
  const names = new Set(open.map((d) => d.name));
  const one = open[0];
  if (names.size === 1 && one?.phone) {
    const total = open.reduce((a, d) => a + d.amount, 0);
    await Linking.openURL(whatsappLink(one.phone, reminderText(one.name, total, rupees)));
    return null;
  }
  await Share.share({ message: bulkReminderText(open) });
  return null;
}

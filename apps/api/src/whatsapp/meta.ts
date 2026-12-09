export const graph = () => process.env.WHATSAPP_GRAPH_URL ?? "https://graph.facebook.com/v21.0";

/** What Meta's error codes mean for a shop owner. */
export function friendly(code: number | undefined, msg: string): string {
  if (code === 190) return "The access token is wrong or has expired. Make a new permanent token and connect again.";
  if (code === 131047) return "This customer has not messaged you in the last 24 hours, so WhatsApp only allows an approved template message. Send a template instead.";
  if (code === 131030) return "This number is not on the allowed list. While the number is in test mode, add the recipient under API Setup, To, Manage phone number list.";
  if (code === 131026) return "That number is not on WhatsApp, or cannot receive this message.";
  if (code === 131056 || code === 130429) return "WhatsApp says you are sending too fast. It will be tried again shortly.";
  if (code === 131048) return "WhatsApp stopped this message because too many customers marked your messages as spam.";
  if (code === 132001) return "That template does not exist or is not approved in this language.";
  if (code === 100 || code === 33) return "The Phone number ID is wrong, or this token cannot use it.";
  return `WhatsApp refused the message: ${msg}`;
}

/** Last 10 digits: how a WhatsApp number (919876543210) is matched to a party phone typed any way ("98765 43210"). */
export const tail10 = (n: string) => n.replace(/\D/g, "").slice(-10);

import { redirect } from "next/navigation";

/** No plans or billing exist yet, so there is nothing to show here. */
export default function Subscription() { redirect("/app/settings"); }

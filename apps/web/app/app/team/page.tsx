import { redirect } from "next/navigation";

/** People are managed in one place: Settings, Users. */
export default function Team() { redirect("/app/settings/users"); }

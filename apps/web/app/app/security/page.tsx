import { redirect } from "next/navigation";

/** Security now lives on the My account page. */
export default function Security() { redirect("/app/profile"); }

"use client";
import { usePathname, useRouter } from "next/navigation";
import { cameFrom } from "./nav-trail";

/**
 * Leaving a form (Save or Cancel) goes back to the page you opened it from: the customer, the order, a report, a list.
 * When there is no earlier page in the app (the form was opened directly), it goes to `fallback`.
 */
export function useReturn(): (fallback: string) => void {
  const router = useRouter(), path = usePathname();
  return (fallback) => {
    const prev = cameFrom(path);
    if (prev && prev.startsWith("/app") && prev !== path) router.back(); else router.push(fallback);
  };
}

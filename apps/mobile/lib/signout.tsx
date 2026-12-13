import { useState } from "react";
import { router } from "expo-router";
import { api } from "./client";
import { ConfirmSheet } from "./sheets";

/** Sign out with a "Sign out?" check, used by More and My profile so both say the same thing. */
export function useSignOut() {
  const [open, setOpen] = useState(false);
  const sheet = (
    <ConfirmSheet visible={open} title="Sign out?" message="You will need your email and password (or a code) to sign in again." confirmLabel="Sign out" danger={false}
      onConfirm={async () => { await api.logout(); router.replace("/login"); }} onClose={() => setOpen(false)} />
  );
  return { ask: () => setOpen(true), sheet };
}

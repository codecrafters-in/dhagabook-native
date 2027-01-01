import { z } from "zod";

export const EmailSchema = z.email().max(254).transform((e) => e.trim().toLowerCase());
export const PasswordSchema = z.string().min(10, "Use at least 10 characters").max(128);
export const OtpCodeSchema = z.string().regex(/^\d{6}$/, "Code is 6 digits");

export const SignUpSchema = z.object({ email: EmailSchema, password: PasswordSchema, name: z.string().trim().min(1).max(100) });
export const ProfileSchema = z.object({ name: z.string().trim().min(1, "Enter your name").max(100), phone: z.string().trim().max(20).regex(/^[0-9+\- ]*$/, "Mobile number can only have digits").default("") });
export const LANGUAGES = ["en", "hi", "gu"] as const;
export type Language = (typeof LANGUAGES)[number];
/** A 200 KB photo as base64 plus its data-URL header. */
export const AVATAR_MAX_CHARS = 280_000;
/** Any part of the profile may change on its own: a photo or language change does not resend the name. */
export const ProfilePatchSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100).optional(),
  phone: z.string().trim().max(20).regex(/^[0-9+\- ]*$/, "Mobile number can only have digits").optional(),
  language: z.enum(LANGUAGES).optional(),
  avatar: z.string().max(AVATAR_MAX_CHARS).regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+=*$/, "Use a JPG or PNG photo under 200 KB").nullable().optional(),
});
export const ChangePasswordSchema = z.object({ oldPassword: z.string().min(1, "Enter your current password").max(128), newPassword: PasswordSchema });
/** Deleting an account cannot be undone, so it asks for the password and the word DELETE. */
export const DeleteAccountSchema = z.object({ password: z.string().min(1, "Enter your password").max(128), confirm: z.string().trim().refine((x) => x.toUpperCase() === "DELETE", "Type DELETE to confirm") });
/** What goes with the account: the companies this person owns (with how many other people lose access) and the ones they only leave. */
export interface DeletionPlan { owned: { id: string; name: string; others: number }[]; joined: { id: string; name: string }[] }
export const LoginSchema = z.object({ email: EmailSchema, password: z.string().min(1).max(128), device: z.string().max(100).optional() });
export const OtpRequestSchema = z.object({ email: EmailSchema });
/** Used for both sign-in with a code and email verification (device is ignored for the latter). */
export const OtpVerifySchema = z.object({ email: EmailSchema, code: OtpCodeSchema, device: z.string().max(100).optional() });
export const ForgotPasswordSchema = z.object({ email: EmailSchema });
export const ResetPasswordSchema = z.object({ email: EmailSchema, code: OtpCodeSchema, newPassword: PasswordSchema });
export const RefreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });

export interface TokenPair { accessToken: string; refreshToken: string; expiresIn: number }
export interface SessionInfo { id: string; device: string | null; createdAt: string; current: boolean }

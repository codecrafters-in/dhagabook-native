import { z } from "zod";

export const EmailSchema = z.email().max(254).transform((e) => e.trim().toLowerCase());
export const PasswordSchema = z.string().min(10, "Use at least 10 characters").max(128);
export const OtpCodeSchema = z.string().regex(/^\d{6}$/, "Code is 6 digits");

export const SignUpSchema = z.object({ email: EmailSchema, password: PasswordSchema, name: z.string().trim().min(1).max(100) });
export const ProfileSchema = z.object({ name: z.string().trim().min(1, "Enter your name").max(100), phone: z.string().trim().max(20).regex(/^[0-9+\- ]*$/, "Mobile number can only have digits").default("") });
export const ChangePasswordSchema = z.object({ oldPassword: z.string().min(1, "Enter your current password").max(128), newPassword: PasswordSchema });
export const LoginSchema = z.object({ email: EmailSchema, password: z.string().min(1).max(128), device: z.string().max(100).optional() });
export const OtpRequestSchema = z.object({ email: EmailSchema });
/** Used for both sign-in with a code and email verification (device is ignored for the latter). */
export const OtpVerifySchema = z.object({ email: EmailSchema, code: OtpCodeSchema, device: z.string().max(100).optional() });
export const ForgotPasswordSchema = z.object({ email: EmailSchema });
export const ResetPasswordSchema = z.object({ email: EmailSchema, code: OtpCodeSchema, newPassword: PasswordSchema });
export const RefreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });

export interface TokenPair { accessToken: string; refreshToken: string; expiresIn: number }
export interface SessionInfo { id: string; device: string | null; createdAt: string; current: boolean }

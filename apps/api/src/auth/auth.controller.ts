import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req } from "@nestjs/common";
import { DeleteAccountSchema, ForgotPasswordSchema, LoginSchema, ChangePasswordSchema, ProfilePatchSchema, OtpRequestSchema, OtpVerifySchema, RefreshSchema, ResetPasswordSchema, SignUpSchema } from "@dhagabook/shared";
import { parse } from "../common/zod";
import { AuthService } from "./auth.service";
import { Authed, type AuthedRequest } from "./auth.guard";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("signup") signUp(@Body() b: unknown) { const x = parse(SignUpSchema, b); return this.auth.signUp(x.email, x.password, x.name); }
  @Post("login") @HttpCode(200) login(@Req() r: { ip: string }, @Body() b: unknown) { const x = parse(LoginSchema, b); return this.auth.login(x.email, x.password, x.device, r.ip); }

  @Post("otp/request") @HttpCode(204) async otpRequest(@Body() b: unknown) { await this.auth.requestOtp(parse(OtpRequestSchema, b).email, "login"); }
  @Post("otp/verify") @HttpCode(200) otpVerify(@Body() b: unknown) { const x = parse(OtpVerifySchema, b); return this.auth.verifyOtpLogin(x.email, x.code, x.device); }

  @Post("verify-email") @HttpCode(204) async verifyEmail(@Body() b: unknown) { const x = parse(OtpVerifySchema, b); await this.auth.verifyEmail(x.email, x.code); }
  @Authed() @Post("resend-verification") @HttpCode(204) async resend(@Req() r: AuthedRequest) { await this.auth.resendVerification(r.auth.userId); }

  @Post("forgot-password") @HttpCode(204) async forgot(@Body() b: unknown) { await this.auth.requestOtp(parse(ForgotPasswordSchema, b).email, "reset_password"); }
  @Post("reset-password") @HttpCode(204) async reset(@Body() b: unknown) { const x = parse(ResetPasswordSchema, b); await this.auth.resetPassword(x.email, x.code, x.newPassword); }

  @Post("refresh") @HttpCode(200) refresh(@Body() b: unknown) { return this.auth.refresh(parse(RefreshSchema, b).refreshToken); }

  @Authed() @Post("logout") @HttpCode(204) async logout(@Req() r: AuthedRequest) { await this.auth.logout(r.auth.sid); }
  @Authed() @Post("logout-all") @HttpCode(204) async logoutAll(@Req() r: AuthedRequest) { await this.auth.logoutAll(r.auth.userId); }
  @Authed() @Delete("sessions/:sid") @HttpCode(204) async revoke(@Req() r: AuthedRequest, @Param("sid", new ParseUUIDPipe()) sid: string) { await this.auth.revokeSession(r.auth.userId, sid); }
  @Authed() @Post("change-password") @HttpCode(204) async changePassword(@Req() r: AuthedRequest, @Body() b: unknown) { const x = parse(ChangePasswordSchema, b); await this.auth.changePassword(r.auth.userId, r.auth.sid, x.oldPassword, x.newPassword); }
  @Authed() @Get("delete-account") deletionPlan(@Req() r: AuthedRequest) { return this.auth.deletionPlan(r.auth.userId); }
  @Authed() @Post("delete-account") @HttpCode(204) async deleteAccount(@Req() r: AuthedRequest, @Body() b: unknown) { await this.auth.deleteAccount(r.auth.userId, parse(DeleteAccountSchema, b).password); }
  @Authed() @Get("sessions") sessions(@Req() r: AuthedRequest) { return this.auth.sessions(r.auth.userId, r.auth.sid); }
  @Authed() @Get("me") async me(@Req() r: AuthedRequest) { return { userId: r.auth.userId, email: r.auth.email, emailVerified: r.auth.verified, teamId: r.auth.teamId, ...(await this.auth.profile(r.auth.userId)) }; }
  @Authed() @Patch("me") async updateMe(@Req() r: AuthedRequest, @Body() b: unknown) { const x = parse(ProfilePatchSchema, b); await this.auth.updateProfile(r.auth.userId, x); return this.auth.profile(r.auth.userId); }
}

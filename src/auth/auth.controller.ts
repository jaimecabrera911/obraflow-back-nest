import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { RateLimit } from '../ratelimit/rate-limit.decorator.js';
import {
  CurrentAuth,
  Public,
  RequirePermissions,
} from '../security/decorators.js';
import { AuthContext } from '../security/auth-context.js';
import { AuthService } from './auth.service.js';
import {
  ChangePasswordSchema,
  ForgotPasswordSchema,
  LoginSchema,
  LogoutSchema,
  RefreshSchema,
  RegisterSchema,
  ResendVerificationSchema,
  ResetPasswordSchema,
  SwitchTenantSchema,
  UpdateExtendedProfileSchema,
  UpdateProfileSchema,
  VerifyEmailSchema,
} from './auth.schemas.js';
import type {
  ChangePasswordBody,
  ForgotPasswordBody,
  LoginBody,
  LogoutBody,
  RefreshBody,
  RegisterBody,
  ResendVerificationBody,
  ResetPasswordBody,
  SwitchTenantBody,
  UpdateExtendedProfileBody,
  UpdateProfileBody,
  VerifyEmailBody,
} from './auth.schemas.js';

const MINUTE = 60_000;

/** Rutas de /api/v1/auth. Mismos métodos, códigos, seguridad y rate limit que RegisterRoutes en Go. */
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @RateLimit({
    scope: 'register-ip',
    limit: 5,
    windowMs: 60 * MINUTE,
    key: 'ip',
  })
  @Post('register')
  register(@Body(new ZodValidationPipe(RegisterSchema)) body: RegisterBody) {
    return this.auth.register(
      body.name,
      body.email,
      body.password,
      body.tenantName,
    );
  }

  @Public()
  @HttpCode(200)
  @Post('verify-email')
  verifyEmail(
    @Body(new ZodValidationPipe(VerifyEmailSchema)) body: VerifyEmailBody,
  ) {
    return this.auth.verifyEmail(body.token);
  }

  @Public()
  @HttpCode(202)
  @Post('resend-verification')
  resendVerification(
    @Body(new ZodValidationPipe(ResendVerificationSchema))
    body: ResendVerificationBody,
  ) {
    return this.auth.resendVerification(body.email);
  }

  @Public()
  @RateLimit(
    { scope: 'login-ip', limit: 10, windowMs: MINUTE, key: 'ip' },
    { scope: 'login-email', limit: 5, windowMs: MINUTE, key: 'emailOrIp' },
  )
  @HttpCode(200)
  @Post('login')
  login(@Body(new ZodValidationPipe(LoginSchema)) body: LoginBody) {
    return this.auth.login(body.identifier ?? body.email ?? '', body.password);
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  refresh(@Body(new ZodValidationPipe(RefreshSchema)) body: RefreshBody) {
    return this.auth.refresh(body.refreshToken);
  }

  @Public()
  @HttpCode(204)
  @Post('logout')
  async logout(@Body(new ZodValidationPipe(LogoutSchema)) body: LogoutBody) {
    await this.auth.logout(body.refreshToken);
  }

  @RequirePermissions()
  @HttpCode(200)
  @Post('switch-tenant')
  switchTenant(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(SwitchTenantSchema)) body: SwitchTenantBody,
  ) {
    return this.auth.switchTenant(auth, body.tenantId);
  }

  @RequirePermissions()
  @HttpCode(200)
  @Get('me')
  me(@CurrentAuth() auth: AuthContext) {
    return this.auth.me(auth);
  }

  @RequirePermissions()
  @HttpCode(200)
  @Patch('me')
  updateProfile(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(UpdateProfileSchema)) body: UpdateProfileBody,
  ) {
    return this.auth.updateProfile(auth.userId, body.name);
  }

  @RequirePermissions()
  @HttpCode(200)
  @Get('me/profile')
  getExtendedProfile(@CurrentAuth() auth: AuthContext) {
    return this.auth.getExtendedProfile(auth.userId);
  }

  @RequirePermissions()
  @HttpCode(200)
  @Patch('me/profile')
  updateExtendedProfile(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(UpdateExtendedProfileSchema))
    body: UpdateExtendedProfileBody,
  ) {
    return this.auth.updateExtendedProfile(auth.userId, body);
  }

  @RequirePermissions()
  @HttpCode(204)
  @Post('me/password')
  async changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(ChangePasswordSchema)) body: ChangePasswordBody,
  ) {
    await this.auth.changePassword(
      auth,
      body.currentPassword,
      body.newPassword,
    );
  }

  @Public()
  @RateLimit(
    { scope: 'forgot-ip', limit: 10, windowMs: 15 * MINUTE, key: 'ip' },
    {
      scope: 'forgot-email',
      limit: 3,
      windowMs: 15 * MINUTE,
      key: 'emailOrIp',
    },
  )
  @HttpCode(202)
  @Post('forgot-password')
  forgotPassword(
    @Body(new ZodValidationPipe(ForgotPasswordSchema)) body: ForgotPasswordBody,
  ) {
    return this.auth.forgotPassword(body.email);
  }

  @Public()
  @HttpCode(200)
  @Post('reset-password')
  resetPassword(
    @Body(new ZodValidationPipe(ResetPasswordSchema)) body: ResetPasswordBody,
  ) {
    return this.auth.resetPassword(body.token, body.password);
  }
}

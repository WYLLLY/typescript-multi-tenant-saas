import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { IdentityService, clearSession } from './service';
import {
  EmailInput,
  EmptyInput,
  LoginInput,
  parse,
  PasswordInput,
  RegisterInput,
  ResetInput,
  SessionGuard,
  TokenInput,
} from './http';
import { problem } from './security';
import type { AuthenticatedRequest } from './types';
@Controller('api/v1')
export class IdentityController {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}
  @Get('auth/csrf') csrf(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.identity.csrf(req, res);
  }
  @Post('auth/register') @HttpCode(202) async register(@Req() req: Request, @Body() body: unknown) {
    await this.identity.requireCsrf(req);
    return this.identity.register(req, parse(RegisterInput, body));
  }
  @Post('auth/verify-email') @HttpCode(200) async verify(
    @Req() req: Request,
    @Body() body: unknown,
  ) {
    await this.identity.requireCsrf(req);
    return this.identity.verify(req, parse(TokenInput, body).token);
  }
  @Post('auth/login') @HttpCode(200) async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    await this.identity.requireCsrf(req);
    return this.identity.login(req, res, parse(LoginInput, body));
  }
  @Post('auth/forgot-password') @HttpCode(202) async forgot(
    @Req() req: Request,
    @Body() body: unknown,
  ) {
    await this.identity.requireCsrf(req);
    return this.identity.forgot(req, parse(EmailInput, body).email);
  }
  @Post('auth/reset-password') @HttpCode(200) async reset(
    @Req() req: Request,
    @Body() body: unknown,
  ) {
    await this.identity.requireCsrf(req);
    const input = parse(ResetInput, body);
    return this.identity.reset(req, input.token, input.password);
  }
  @Get('me') @UseGuards(SessionGuard) me(@Req() req: AuthenticatedRequest) {
    return this.identity.me(req.principal);
  }
  @Get('auth/sessions') @UseGuards(SessionGuard) sessions(@Req() req: AuthenticatedRequest) {
    return this.identity.sessions(req.principal);
  }
  @Post('auth/logout') @HttpCode(200) @UseGuards(SessionGuard) async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    parse(EmptyInput, body);
    const result = await this.identity.logout(req.principal, false);
    clearSession(res);
    return result;
  }
  @Post('auth/logout-all') @HttpCode(200) @UseGuards(SessionGuard) async logoutAll(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    parse(EmptyInput, body);
    const result = await this.identity.logout(req.principal, true);
    clearSession(res);
    return result;
  }
  @Post('auth/reauth') @HttpCode(200) @UseGuards(SessionGuard) reauth(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ) {
    return this.identity.reauth(req, req.principal, parse(PasswordInput, body).password);
  }
  @Delete('auth/sessions/:id') @UseGuards(SessionGuard) async revoke(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) problem(404, 'NOT_FOUND');
    const result = await this.identity.revoke(req.principal, id);
    if (id === req.principal.sessionId) clearSession(res);
    return result;
  }
}

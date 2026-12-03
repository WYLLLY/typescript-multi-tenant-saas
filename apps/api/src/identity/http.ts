import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Injectable,
  Inject,
  CanActivate,
  ExecutionContext,
} from '@nestjs/common';
import type { Response } from 'express';
import { plainToInstance, Transform, type ClassConstructor } from 'class-transformer';
import { IsEmail, IsString, Length, Matches, validateSync } from 'class-validator';
import { IdentityService } from './service';
import { problem } from './security';
import type { AuthenticatedRequest } from './types';
export class LoginInput {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @Length(3, 254)
  email!: string;
  @IsString() @Length(15, 128) password!: string;
}
export class RegisterInput extends LoginInput {
  @IsString() @Length(1, 100) @Matches(/\S/) displayName!: string;
}
export class EmailInput {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @Length(3, 254)
  email!: string;
}
export class TokenInput {
  @IsString() @Matches(/^[\w-]{43}$/) token!: string;
}
export class PasswordInput {
  @IsString() @Length(15, 128) password!: string;
}
export class ResetInput extends TokenInput {
  @IsString() @Length(15, 128) password!: string;
}
export class EmptyInput {}
export function parse<T extends object>(cls: ClassConstructor<T>, body: unknown): T {
  if (!body || typeof body !== 'object' || Array.isArray(body)) problem(422, 'INPUT_INVALID');
  const instance = plainToInstance(cls, body);
  if (cls === EmptyInput) {
    if (Object.keys(body).length) problem(422, 'INPUT_INVALID');
    return instance;
  }
  if (
    validateSync(instance, {
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
    }).length
  )
    problem(422, 'INPUT_INVALID');
  // Email normalization is explicit without silently modifying password content.
  return instance;
}
@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const status =
      error instanceof HttpException
        ? error.getStatus()
        : typeof error === 'object' &&
            error !== null &&
            'status' in error &&
            typeof error.status === 'number'
          ? error.status
          : 500;
    const detail = error instanceof HttpException ? error.getResponse() : undefined;
    const code =
      typeof detail === 'object' && detail !== null && 'code' in detail
        ? String(detail.code)
        : status === 404
          ? 'NOT_FOUND'
          : status === 413
            ? 'BODY_TOO_LARGE'
            : status === 400
              ? 'INPUT_INVALID'
              : 'INTERNAL_ERROR';
    response
      .status(status)
      .type('application/problem+json')
      .json({
        type: 'about:blank',
        status,
        code,
        title: code.replaceAll('_', ' '),
        requestId: response.getHeader('X-Request-ID'),
      });
  }
}
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const res = context.switchToHttp().getResponse<Response>();
    const p = await this.identity.principal(req);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) await this.identity.requireCsrf(req, p);
    req.principal = p;
    res.once('finish', () => {
      void this.identity.repository.touch(p).catch(() => {
        /* A failed optional touch never revives or authorizes a session. */
      });
    });
    return true;
  }
}

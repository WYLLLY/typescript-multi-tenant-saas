import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { SessionGuard, type AuthenticatedRequest } from '../identity';
import { EmptyInput, parse, TokenInput } from '../identity/http';
import { OrganizationsService } from './service';
import {
  InvitationInput,
  OrganizationInput,
  OrganizationNameInput,
  RoleInput,
  TeamInput,
  UserInput,
} from './dto';
function etag<T extends { version: number }>(res: Response, value: T) {
  res.setHeader('ETag', `"${value.version}"`);
  return value;
}
@Controller('api/v1')
@UseGuards(SessionGuard)
export class OrganizationsController {
  constructor(@Inject(OrganizationsService) readonly organizations: OrganizationsService) {}
  @Get('me/organizations') list(@Req() req: AuthenticatedRequest) {
    return this.organizations.list(req.principal);
  }
  @Post('organizations') async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.organizations.create(req.principal, parse(OrganizationInput, body), key),
    );
  }
  @Get('organizations/:org') async get(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(res, await this.organizations.get(req.principal, org));
  }
  @Patch('organizations/:org') async update(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.organizations.update(
        req.principal,
        org,
        parse(OrganizationNameInput, body).name,
        version,
      ),
    );
  }
  @Post('organizations/:org/ownership-transfer') @HttpCode(200) async transfer(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.organizations.transfer(req.principal, org, parse(UserInput, body).userId, version),
    );
  }
  @Get('organizations/:org/members') members(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
  ) {
    return this.organizations.members(req.principal, org);
  }
  @Patch('organizations/:org/members/:user') async role(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('user') user: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.organizations.role(req.principal, org, user, parse(RoleInput, body).role, version),
    );
  }
  @Delete('organizations/:org/members/:user') remove(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('user') user: string,
  ) {
    return this.organizations.removeMember(req.principal, org, user);
  }
  @Get('organizations/:org/teams') teams(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
  ) {
    return this.organizations.teams(req.principal, org);
  }
  @Post('organizations/:org/teams') async createTeam(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.organizations.createTeam(req.principal, org, parse(TeamInput, body).name, key),
    );
  }
  @Get('organizations/:org/teams/:team') async getTeam(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('team') team: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(res, await this.organizations.getTeam(req.principal, org, team));
  }
  @Patch('organizations/:org/teams/:team') async updateTeam(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('team') team: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.organizations.updateTeam(
        req.principal,
        org,
        team,
        parse(TeamInput, body).name,
        version,
      ),
    );
  }
  @Post('organizations/:org/teams/:team/archive') @HttpCode(200) async archive(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('team') team: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    parse(EmptyInput, body);
    return etag(res, await this.organizations.lifecycle(req.principal, org, team, false, version));
  }
  @Post('organizations/:org/teams/:team/restore') @HttpCode(200) async restore(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('team') team: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    parse(EmptyInput, body);
    return etag(res, await this.organizations.lifecycle(req.principal, org, team, true, version));
  }
  @Get('organizations/:org/teams/:team/members') teamMembers(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('team') team: string,
  ) {
    return this.organizations.teamMembers(req.principal, org, team);
  }
  @Post('organizations/:org/teams/:team/members') addTeamMember(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('team') team: string,
    @Body() body: unknown,
  ) {
    return this.organizations.addTeamMember(
      req.principal,
      org,
      team,
      parse(UserInput, body).userId,
    );
  }
  @Delete('organizations/:org/teams/:team/members/:user') removeTeamMember(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('team') team: string,
    @Param('user') user: string,
  ) {
    return this.organizations.removeTeamMember(req.principal, org, team, user);
  }
  @Get('organizations/:org/invitations') invitations(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
  ) {
    return this.organizations.invitations(req.principal, org);
  }
  @Post('organizations/:org/invitations') invite(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.organizations.invite(req.principal, org, parse(InvitationInput, body), key);
  }
  @Delete('organizations/:org/invitations/:invitation') revoke(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('invitation') invitation: string,
  ) {
    return this.organizations.revokeInvitation(req.principal, org, invitation);
  }
  @Post('invitations/accept') @HttpCode(200) accept(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ) {
    return this.organizations.accept(req.principal, parse(TokenInput, body).token);
  }
}

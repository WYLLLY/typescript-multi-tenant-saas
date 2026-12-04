import {
  applyDecorators,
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
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiExtraModels,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { SessionGuard, type AuthenticatedRequest } from '../identity';
import { EmptyInput, parse } from '../identity/http';
import { problem } from '../identity/security';
import {
  AssigneePageResponse,
  CommentInput,
  CommentPageResponse,
  CommentResponse,
  ProjectCreate,
  ProjectPageResponse,
  ProjectPatch,
  ProjectResponse,
  ProblemDetailsResponse,
  TaskCreate,
  TaskDeletionResponse,
  TaskPageResponse,
  TaskPatch,
  TaskResponse,
} from './dto';
import { workQuery } from './rules';
import { WorkService } from './service';
import type { ClassConstructor } from 'class-transformer';
function input<T extends object>(cls: ClassConstructor<T>, body: unknown, nonempty = false) {
  const parsed = parse(cls, body);
  if (nonempty && !Object.values(parsed).some((v) => v !== undefined))
    problem(422, 'INPUT_INVALID');
  if (Object.values(parsed).some((v) => typeof v === 'string' && v.includes('\0')))
    problem(422, 'INPUT_INVALID');
  return parsed;
}
function etag<T extends { version: number }>(res: Response, value: T) {
  res.setHeader('ETag', `"${value.version}"`);
  return value;
}
function versionHeader() {
  return applyDecorators(
    mutationHeaders(),
    ApiHeader({
      name: 'If-Match',
      required: true,
      schema: { type: 'string', pattern: '^"[1-9][0-9]{0,8}"$' },
    }),
  );
}
function intentHeader() {
  return applyDecorators(
    mutationHeaders(),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      schema: { type: 'string', minLength: 16, maxLength: 128, pattern: '^[A-Za-z0-9_-]{16,128}$' },
    }),
  );
}
function mutationHeaders() {
  return applyDecorators(
    ApiHeader({
      name: 'X-CSRF-Token',
      required: true,
      schema: { type: 'string', minLength: 43, maxLength: 43 },
    }),
    ApiHeader({
      name: 'Origin',
      required: true,
      description: 'Exact configured public application origin.',
      schema: { type: 'string', format: 'uri' },
    }),
  );
}
function workResponse(status: number, type: ClassConstructor<object>, versioned = true) {
  return ApiResponse({
    status,
    type,
    ...(versioned
      ? {
          headers: {
            ETag: {
              description: 'Current optimistic resource version.',
              schema: { type: 'string', pattern: '^"[1-9][0-9]*"$' },
            },
          },
        }
      : {}),
  });
}
function workError(status: number, description: string) {
  return ApiResponse({
    status,
    description,
    content: {
      'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDetailsResponse) } },
    },
  });
}
function queries(kind: 'projects' | 'tasks' | 'projectTasks' | 'comments') {
  const names = [
    'limit',
    'cursor',
    ...(kind === 'comments' ? [] : ['q']),
    ...(kind === 'projects' ? ['teamId', 'archived'] : []),
    ...(kind === 'tasks' ? ['teamId', 'projectId'] : []),
    ...(['tasks', 'projectTasks'].includes(kind)
      ? ['status', 'priority', 'assigneeUserId', 'dueFrom', 'dueTo']
      : []),
  ];
  return applyDecorators(
    ...names.map((name) =>
      ApiQuery({
        name,
        required: false,
        schema:
          name === 'limit'
            ? { type: 'integer', minimum: 1, maximum: 100, default: 25 }
            : name === 'archived'
              ? { type: 'string', enum: ['active', 'archived', 'all'], default: 'active' }
              : name === 'status'
                ? { type: 'string', enum: ['TODO', 'IN_PROGRESS', 'DONE'] }
                : name === 'priority'
                  ? { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH'] }
                  : name === 'q'
                    ? { type: 'string', maxLength: 100, pattern: '^[^\\u0000]*$' }
                    : name === 'cursor'
                      ? { type: 'string', minLength: 1, maxLength: 2048 }
                      : name === 'dueFrom' || name === 'dueTo'
                        ? {
                            type: 'string',
                            format: 'date',
                            pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',
                          }
                        : name === 'assigneeUserId'
                          ? {
                              type: 'string',
                              pattern:
                                '^(unassigned|[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12})$',
                            }
                          : { type: 'string', format: 'uuid' },
      }),
    ),
  );
}
@ApiTags('work')
@ApiExtraModels(ProblemDetailsResponse)
@ApiCookieAuth('session')
@workError(401, 'SESSION_INVALID: absent, expired or revoked current session.')
@workError(403, 'FORBIDDEN, CSRF_INVALID or ORIGIN_INVALID: authenticated action rejected.')
@workError(404, 'NOT_FOUND or ASSIGNEE_NOT_FOUND: unknown, deleted or out-of-scope resource.')
@workError(
  409,
  'PROJECT_QUOTA, PROJECT_ARCHIVED, TEAM_ARCHIVED, IDEMPOTENCY_MISMATCH or CONCURRENT_CHANGE.',
)
@workError(412, 'VERSION_STALE: stale or malformed resource version.')
@workError(422, 'INPUT_INVALID, QUERY_INVALID, CURSOR_INVALID or IDEMPOTENCY_KEY_INVALID.')
@workError(428, 'IF_MATCH_REQUIRED: missing resource version.')
@workError(500, 'INTERNAL_ERROR: atomic write rolled back; details redacted.')
@workError(503, 'Dependency unavailable; no successful mutation implied.')
@ApiParam({ name: 'org', type: String, format: 'uuid' })
@Controller('api/v1/organizations/:org')
@UseGuards(SessionGuard)
export class WorkController {
  constructor(@Inject(WorkService) private readonly work: WorkService) {}
  @Get('projects')
  @ApiOperation({ operationId: 'listProjects' })
  @queries('projects')
  @workResponse(200, ProjectPageResponse, false)
  projects(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Query() raw: Record<string, unknown>,
  ) {
    return this.work.projects(req.principal, org, workQuery(raw, 'projects'));
  }
  @Post('projects')
  @ApiOperation({ operationId: 'createProject' })
  @intentHeader()
  @ApiBody({ type: ProjectCreate })
  @workResponse(201, ProjectResponse)
  async createProject(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.work.createProject(req.principal, org, input(ProjectCreate, body), key),
    );
  }
  @Get('projects/:project')
  @ApiOperation({ operationId: 'getProject' })
  @ApiParam({ name: 'project', type: String, format: 'uuid' })
  @workResponse(200, ProjectResponse)
  async getProject(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('project') project: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(res, await this.work.getProject(req.principal, org, project));
  }
  @Patch('projects/:project')
  @ApiOperation({ operationId: 'updateProject' })
  @ApiParam({ name: 'project', type: String, format: 'uuid' })
  @versionHeader()
  @ApiBody({ type: ProjectPatch })
  @workResponse(200, ProjectResponse)
  async updateProject(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('project') project: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.work.updateProject(
        req.principal,
        org,
        project,
        input(ProjectPatch, body, true),
        version,
      ),
    );
  }
  @Post('projects/:project/archive')
  @HttpCode(200)
  @ApiOperation({ operationId: 'archiveProject' })
  @ApiParam({ name: 'project', type: String, format: 'uuid' })
  @versionHeader()
  @ApiBody({ schema: { type: 'object', additionalProperties: false } })
  @workResponse(200, ProjectResponse)
  async archive(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('project') project: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    input(EmptyInput, body);
    return etag(res, await this.work.lifecycle(req.principal, org, project, false, version));
  }
  @Post('projects/:project/restore')
  @HttpCode(200)
  @ApiOperation({ operationId: 'restoreProject' })
  @ApiParam({ name: 'project', type: String, format: 'uuid' })
  @versionHeader()
  @ApiBody({ schema: { type: 'object', additionalProperties: false } })
  @workResponse(200, ProjectResponse)
  async restore(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('project') project: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    input(EmptyInput, body);
    return etag(res, await this.work.lifecycle(req.principal, org, project, true, version));
  }
  @Get('projects/:project/assignees')
  @ApiOperation({ operationId: 'listAssignees' })
  @ApiParam({ name: 'project', type: String, format: 'uuid' })
  @workResponse(200, AssigneePageResponse, false)
  assignees(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('project') project: string,
  ) {
    return this.work.assignees(req.principal, org, project);
  }
  @Get('projects/:project/tasks')
  @ApiOperation({ operationId: 'listProjectTasks' })
  @ApiParam({ name: 'project', type: String, format: 'uuid' })
  @queries('projectTasks')
  @workResponse(200, TaskPageResponse, false)
  tasks(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('project') project: string,
    @Query() raw: Record<string, unknown>,
  ) {
    return this.work.tasks(req.principal, org, workQuery(raw, 'projectTasks'), project);
  }
  @Get('tasks')
  @ApiOperation({ operationId: 'listTasks' })
  @queries('tasks')
  @workResponse(200, TaskPageResponse, false)
  allTasks(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Query() raw: Record<string, unknown>,
  ) {
    return this.work.tasks(req.principal, org, workQuery(raw, 'tasks'));
  }
  @Post('projects/:project/tasks')
  @ApiOperation({ operationId: 'createTask' })
  @ApiParam({ name: 'project', type: String, format: 'uuid' })
  @intentHeader()
  @ApiBody({ type: TaskCreate })
  @workResponse(201, TaskResponse)
  async createTask(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('project') project: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.work.createTask(req.principal, org, project, input(TaskCreate, body), key),
    );
  }
  @Get('tasks/:task')
  @ApiOperation({ operationId: 'getTask' })
  @ApiParam({ name: 'task', type: String, format: 'uuid' })
  @workResponse(200, TaskResponse)
  async getTask(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('task') task: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(res, await this.work.getTask(req.principal, org, task));
  }
  @Patch('tasks/:task')
  @ApiOperation({ operationId: 'updateTask' })
  @ApiParam({ name: 'task', type: String, format: 'uuid' })
  @versionHeader()
  @ApiBody({ type: TaskPatch })
  @workResponse(200, TaskResponse)
  async updateTask(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('task') task: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.work.updateTask(req.principal, org, task, input(TaskPatch, body, true), version),
    );
  }
  @Delete('tasks/:task')
  @ApiOperation({ operationId: 'deleteTask' })
  @ApiParam({ name: 'task', type: String, format: 'uuid' })
  @versionHeader()
  @workResponse(200, TaskDeletionResponse)
  async deleteTask(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('task') task: string,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(res, await this.work.deleteTask(req.principal, org, task, version));
  }
  @Get('tasks/:task/comments')
  @ApiOperation({ operationId: 'listComments' })
  @ApiParam({ name: 'task', type: String, format: 'uuid' })
  @queries('comments')
  @workResponse(200, CommentPageResponse, false)
  comments(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('task') task: string,
    @Query() raw: Record<string, unknown>,
  ) {
    return this.work.comments(req.principal, org, task, workQuery(raw, 'comments'));
  }
  @Post('tasks/:task/comments')
  @ApiOperation({ operationId: 'createComment' })
  @ApiParam({ name: 'task', type: String, format: 'uuid' })
  @intentHeader()
  @ApiBody({ type: CommentInput })
  @workResponse(201, CommentResponse)
  async createComment(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('task') task: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.work.createComment(req.principal, org, task, input(CommentInput, body).body, key),
    );
  }
  @Patch('comments/:comment')
  @ApiOperation({ operationId: 'updateComment' })
  @ApiParam({ name: 'comment', type: String, format: 'uuid' })
  @versionHeader()
  @ApiBody({ type: CommentInput })
  @workResponse(200, CommentResponse)
  async updateComment(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('comment') comment: string,
    @Body() body: unknown,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.work.changeComment(
        req.principal,
        org,
        comment,
        input(CommentInput, body).body,
        version,
      ),
    );
  }
  @Delete('comments/:comment')
  @ApiOperation({ operationId: 'deleteComment' })
  @ApiParam({ name: 'comment', type: String, format: 'uuid' })
  @versionHeader()
  @workResponse(200, CommentResponse)
  async deleteComment(
    @Req() req: AuthenticatedRequest,
    @Param('org') org: string,
    @Param('comment') comment: string,
    @Headers('if-match') version: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return etag(
      res,
      await this.work.changeComment(req.principal, org, comment, undefined, version),
    );
  }
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsString, IsUUID, Matches, ValidateBy, ValidateIf } from 'class-validator';
import { PRIORITIES, STATUSES, validDate, textLength } from './rules';
function SqlTextLength(minimum: number, maximum: number) {
  return ValidateBy({
    name: 'sqlTextLength',
    constraints: [minimum, maximum],
    validator: { validate: (value: unknown) => textLength(value, minimum, maximum) },
  });
}
const present = (_object: unknown, value: unknown) => value !== undefined;
const nullable = (_object: unknown, value: unknown) => value !== undefined && value !== null;
export class ProjectCreate {
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() teamId!: string;
  @ApiProperty({ type: String, maxLength: 160, minLength: 1 })
  @IsString()
  @SqlTextLength(1, 160)
  @Matches(/\S/)
  title!: string;
  @ApiPropertyOptional({ type: String, maxLength: 10000, default: '' })
  @ValidateIf(present)
  @IsString()
  @SqlTextLength(0, 10000)
  description?: string;
}
export class ProjectPatch {
  @ApiPropertyOptional({ type: String, maxLength: 160, minLength: 1 })
  @ValidateIf(present)
  @IsString()
  @SqlTextLength(1, 160)
  @Matches(/\S/)
  title?: string;
  @ApiPropertyOptional({ type: String, maxLength: 10000 })
  @ValidateIf(present)
  @IsString()
  @SqlTextLength(0, 10000)
  description?: string;
}
export class TaskCreate {
  @ApiProperty({ type: String, maxLength: 160, minLength: 1 })
  @IsString()
  @SqlTextLength(1, 160)
  @Matches(/\S/)
  title!: string;
  @ApiPropertyOptional({ type: String, maxLength: 10000, default: '' })
  @ValidateIf(present)
  @IsString()
  @SqlTextLength(0, 10000)
  description?: string;
  @ApiPropertyOptional({ type: String, enum: STATUSES, default: 'TODO' })
  @ValidateIf(present)
  @IsIn(STATUSES)
  status?: 'TODO' | 'IN_PROGRESS' | 'DONE';
  @ApiPropertyOptional({ type: String, enum: PRIORITIES, default: 'MEDIUM' })
  @ValidateIf(present)
  @IsIn(PRIORITIES)
  priority?: 'LOW' | 'MEDIUM' | 'HIGH';
  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @ValidateIf(nullable)
  @ValidateBy({ name: 'calendarDate', validator: { validate: validDate } })
  dueDate?: string | null;
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @ValidateIf(nullable)
  @IsUUID()
  assigneeUserId?: string | null;
}
export class TaskPatch {
  @ApiPropertyOptional({ type: String, maxLength: 160, minLength: 1 })
  @ValidateIf(present)
  @IsString()
  @SqlTextLength(1, 160)
  @Matches(/\S/)
  title?: string;
  @ApiPropertyOptional({ type: String, maxLength: 10000 })
  @ValidateIf(present)
  @IsString()
  @SqlTextLength(0, 10000)
  description?: string;
  @ApiPropertyOptional({ type: String, enum: STATUSES })
  @ValidateIf(present)
  @IsIn(STATUSES)
  status?: 'TODO' | 'IN_PROGRESS' | 'DONE';
  @ApiPropertyOptional({ type: String, enum: PRIORITIES })
  @ValidateIf(present)
  @IsIn(PRIORITIES)
  priority?: 'LOW' | 'MEDIUM' | 'HIGH';
  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @ValidateIf(nullable)
  @ValidateBy({ name: 'calendarDate', validator: { validate: validDate } })
  dueDate?: string | null;
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @ValidateIf(nullable)
  @IsUUID()
  assigneeUserId?: string | null;
}
export class CommentInput {
  @ApiProperty({ type: String, minLength: 1, maxLength: 10000 })
  @IsString()
  @SqlTextLength(1, 10000)
  @Matches(/\S/)
  body!: string;
}
export class ProjectResponse {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, format: 'uuid' }) organizationId!: string;
  @ApiProperty({ type: String, format: 'uuid' }) teamId!: string;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ type: String }) description!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) archivedAt!: string | null;
  @ApiProperty({ type: 'integer', minimum: 1 }) version!: number;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: string;
}
export class TaskResponse {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, format: 'uuid' }) organizationId!: string;
  @ApiProperty({ type: String, format: 'uuid' }) teamId!: string;
  @ApiProperty({ type: String, format: 'uuid' }) projectId!: string;
  @ApiProperty({ type: 'integer' }) number!: number;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ type: String }) description!: string;
  @ApiProperty({ type: String, enum: STATUSES }) status!: 'TODO' | 'IN_PROGRESS' | 'DONE';
  @ApiProperty({ type: String, enum: PRIORITIES }) priority!: 'LOW' | 'MEDIUM' | 'HIGH';
  @ApiProperty({ type: String, format: 'date', nullable: true }) dueDate!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) assigneeUserId!: string | null;
  @ApiProperty({ type: String, format: 'uuid' }) createdByUserId!: string;
  @ApiProperty({ type: 'integer', minimum: 1 }) version!: number;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: string;
}
export class CommentResponse {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, format: 'uuid' }) taskId!: string;
  @ApiProperty({ type: String, format: 'uuid' }) authorUserId!: string;
  @ApiProperty({ type: String }) authorName!: string;
  @ApiProperty({ type: String, nullable: true }) body!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) deletedAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) editedAt!: string | null;
  @ApiProperty({ type: 'integer', minimum: 1 }) version!: number;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: string;
}
export class AssigneeResponse {
  @ApiProperty({ type: String, format: 'uuid' }) userId!: string;
  @ApiProperty({ type: String }) displayName!: string;
}
export class ProjectPageResponse {
  @ApiProperty({ type: [ProjectResponse] }) items!: ProjectResponse[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}
export class TaskPageResponse {
  @ApiProperty({ type: [TaskResponse] }) items!: TaskResponse[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}
export class CommentPageResponse {
  @ApiProperty({ type: [CommentResponse] }) items!: CommentResponse[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}
export class AssigneePageResponse {
  @ApiProperty({ type: [AssigneeResponse] }) items!: AssigneeResponse[];
}
export class TaskDeletionResponse {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: Boolean, enum: [true] }) deleted!: true;
  @ApiProperty({ type: 'integer' }) version!: number;
}
export class ProblemDetailsResponse {
  @ApiProperty({ type: String, example: 'about:blank' }) type!: string;
  @ApiProperty({ type: 'integer', minimum: 400, maximum: 599 }) status!: number;
  @ApiProperty({
    type: String,
    description: 'Stable machine-readable error code; no SQL or private payload.',
  })
  code!: string;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ type: String, format: 'uuid' }) requestId!: string;
}

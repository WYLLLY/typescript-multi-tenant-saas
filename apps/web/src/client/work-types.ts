import type { components } from '../../../../packages/contracts/src/work-api';

// Domain shapes come exclusively from the generated Nest work API contract.
export type WorkProject = components['schemas']['ProjectResponse'];
export type WorkTask = components['schemas']['TaskResponse'];
export type WorkComment = components['schemas']['CommentResponse'];
export type WorkAssignee = components['schemas']['AssigneeResponse'];
export type WorkStatus = WorkTask['status'];
export type WorkPriority = WorkTask['priority'];
export type WorkProjectPage = components['schemas']['ProjectPageResponse'];
export type WorkTaskPage = components['schemas']['TaskPageResponse'];
export type WorkCommentPage = components['schemas']['CommentPageResponse'];

/** Local generic page handling preserves the generated envelope contract. */
export interface WorkPage<T> {
  items: T[];
  nextCursor: WorkProjectPage['nextCursor'];
}

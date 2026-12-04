'use client';

import { useState } from 'react';
import type { OrganizationRole } from '../client/organization-types';
import type { WorkComment } from '../client/work-types';
import { useIdentity } from '../client/identity-context';
import { isCancelled } from '../client/api';
import { useApplication } from './application-provider';
import {
  canManage,
  ConfirmAction,
  LoadingResource,
  MutationNotice,
  ResourceError,
} from './organization-common';
import { useWorkPage, WorkPagination } from './work-common';
import { CommentForm } from './work-forms';

function CommentItem({
  organizationId,
  comment,
  editable,
  reload,
}: {
  organizationId: string;
  comment: WorkComment;
  editable: boolean;
  reload: () => unknown;
}) {
  const { api } = useApplication();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(comment.body ?? '');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [invalid, setInvalid] = useState(false);
  return (
    <article className="work-comment" aria-label={`Comment by ${comment.authorName}`}>
      <header>
        <strong>{comment.authorName}</strong>
        <time dateTime={comment.createdAt}>
          {new Date(comment.createdAt).toLocaleDateString('en-GB')}
        </time>
        {comment.editedAt ? <span>Edited</span> : null}
      </header>
      {comment.deletedAt ? (
        <p className="work-tombstone">Comment removed.</p>
      ) : editing ? (
        <form
          className="compact-form"
          aria-busy={busy}
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            if (!body.trim() || Array.from(body).length > 10000) {
              setInvalid(true);
              return;
            }
            setBusy(true);
            setInvalid(false);
            setFailure(null);
            void api
              .mutate(
                `/organizations/${organizationId}/comments/${comment.id}`,
                'PATCH',
                { body },
                { ifMatch: comment.version },
              )
              .then(async () => {
                await reload();
                setEditing(false);
              })
              .catch((error: unknown) => {
                if (!isCancelled(error)) setFailure(error);
              })
              .finally(() => setBusy(false));
          }}
        >
          <div className="form-field">
            <label htmlFor={`edit-comment-${comment.id}`}>Edit comment</label>
            <textarea
              id={`edit-comment-${comment.id}`}
              value={body}
              rows={4}
              maxLength={20000}
              required
              aria-invalid={invalid}
              aria-describedby={invalid ? `comment-error-${comment.id}` : undefined}
              onChange={(event) => setBody(event.target.value)}
            />
            {invalid ? (
              <p role="alert" id={`comment-error-${comment.id}`} className="field-error">
                Enter a comment of 1–10000 characters.
              </p>
            ) : null}
          </div>
          {failure ? <MutationNotice error={failure} reload={reload} /> : null}
          <div className="work-inline-actions">
            <button className="secondary-button" disabled={busy}>
              Save comment
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setFailure(null);
                setBody(comment.body ?? '');
              }}
            >
              Cancel edit
            </button>
          </div>
        </form>
      ) : (
        <p className="work-plain-text">{comment.body}</p>
      )}
      {editable && !comment.deletedAt && !editing ? (
        <div className="work-inline-actions">
          <button
            className="secondary-button"
            aria-label={`Edit comment by ${comment.authorName}`}
            onClick={() => setEditing(true)}
          >
            Edit comment
          </button>
          <ConfirmAction
            label={`Delete comment by ${comment.authorName}`}
            title="Delete this comment?"
            reload={reload}
            action={async () => {
              await api.mutate(
                `/organizations/${organizationId}/comments/${comment.id}`,
                'DELETE',
                {},
                { ifMatch: comment.version },
              );
              await reload();
            }}
          >
            <span>
              The comment will be replaced by a tombstone. Its text will no longer be shown.
            </span>
          </ConfirmAction>
        </div>
      ) : null}
    </article>
  );
}

export function WorkComments({
  organizationId,
  taskId,
  role,
  writable,
}: {
  organizationId: string;
  taskId: string;
  role: OrganizationRole;
  writable: boolean;
}) {
  const identity = useIdentity();
  const comments = useWorkPage<WorkComment>(
    organizationId,
    'task-comments',
    `/organizations/${organizationId}/tasks/${taskId}/comments`,
  );
  return (
    <section className="settings-card work-comments" aria-labelledby="task-comments-title">
      <h2 id="task-comments-title">Comments</h2>
      {comments.isPending ? (
        <LoadingResource label="comments" />
      ) : comments.isError ? (
        <ResourceError error={comments.error} retry={comments.refetch} />
      ) : comments.data.items.length ? (
        <div className="work-comment-list">
          {comments.data.items.map((comment) => (
            <CommentItem
              key={`${comment.id}-${comment.version}`}
              organizationId={organizationId}
              comment={comment}
              reload={comments.refetch}
              editable={writable && (canManage(role) || comment.authorUserId === identity.id)}
            />
          ))}
        </div>
      ) : (
        <p className="field-help">No comments yet.</p>
      )}
      <WorkPagination page={comments.page} previous={comments.previous} next={comments.next} />
      {writable ? (
        <CommentForm organizationId={organizationId} taskId={taskId} completed={comments.refetch} />
      ) : (
        <p className="field-help">
          Comments are read-only with your current access or project state.
        </p>
      )}
    </section>
  );
}

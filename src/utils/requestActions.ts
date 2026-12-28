import type { DocumentRequest, WorkStatus } from '../types';
import { applyServerRow, pollNow, rowVersion, type ChangeRow } from './dataCollection';
import { ServerError, serverJson } from './serverApi';

// What people do to a request (approve, send back, note progress…). The page only says what was
// done; the server checks who may do it and writes the result (server-php/lib/requests_api.php).

export interface RequestActionBody {
  action:
    | 'approve'
    | 'return'
    | 'return_to_step'
    | 'decline'
    | 'forward'
    | 'resubmit'
    | 'work_status'
    | 'progress_add'
    | 'progress_edit'
    | 'progress_delete';
  /** The step being decided: another one by now is refused (409 decided). */
  stepIndex?: number;
  comment?: string;
  /** What the step records: one field of the form's data, e.g. {review: …}. */
  record?: object;
  /** Summary texts written from the form's data. */
  texts?: { title?: string; details: string; answers?: DocumentRequest['answers'] };
  /** Resubmit: the whole form as filled in now, under its own key, e.g. {memo: …}. */
  form?: object;
  attachments?: DocumentRequest['attachments'];
  toEmployeeId?: string;
  workStatus?: WorkStatus;
  text?: string;
  updateId?: string;
}

/** Does it on the server and shows the result. On a 409 the screen gets the current request, then this throws. */
export const requestAction = async (id: string, body: RequestActionBody): Promise<DocumentRequest> => {
  try {
    const { row } = await serverJson<{ row: ChangeRow }>('POST', `/api/requests/${encodeURIComponent(id)}/actions`, {
      ...body,
      expectedUpdatedAt: rowVersion('requests', id),
    });
    applyServerRow('requests', row);
    return { ...row.data, id: row.id } as DocumentRequest;
  } catch (error) {
    const current = error instanceof ServerError && error.status === 409 ? (error.body.current as ChangeRow | null) : null;
    if (current) applyServerRow('requests', current);
    throw error;
  } finally {
    // The alerts changed too
    void pollNow();
  }
};

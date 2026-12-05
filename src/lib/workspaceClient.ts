export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

export interface TaskListItem {
  id: string;
  title: string;
}

export interface TaskItem {
  id: string;
  title: string;
  notes?: string;
  status: 'needsAction' | 'completed';
  due?: string;
}

export interface ClassroomCourse {
  id: string;
  name: string;
  section?: string;
  courseState?: string;
  alternateLink?: string;
}

export interface ClassroomCourseWorkItem {
  id: string;
  title: string;
  state?: string;
  alternateLink?: string;
}

export interface MeetSpaceRecord {
  name: string;
  meetingUri: string;
  meetingCode: string;
  config?: {
    accessType?: string;
  };
}

export interface GoogleFormSummary {
  formId: string;
  info?: {
    title?: string;
    documentTitle?: string;
  };
  responderUri?: string;
  items?: Array<{ itemId?: string; title?: string }>;
}

export interface GoogleFormResponseItem {
  responseId: string;
  createTime?: string;
  lastSubmittedTime?: string;
}

async function workspaceFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  if (res.status === 204) {
    return {} as T;
  }

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    const apiMessage =
      data?.error?.message ||
      data?.message ||
      `Google Workspace API request failed (${res.status})`;
    const err = new Error(apiMessage) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return data as T;
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// --- Google Drive ---
export async function listDriveFiles(accessToken: string): Promise<DriveFileItem[]> {
  const params = new URLSearchParams({
    pageSize: '20',
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    q: 'trashed = false',
  });
  const data = await workspaceFetch<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  return data.files ?? [];
}

export async function uploadMarkdownToDrive(
  accessToken: string,
  filename: string,
  markdownContent: string
): Promise<DriveFileItem> {
  const boundary = `infralab_${Date.now()}`;
  const metadata = JSON.stringify({
    name: filename,
    mimeType: 'text/markdown',
  });
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/markdown; charset=UTF-8\r\n\r\n` +
    `${markdownContent}\r\n` +
    `--${boundary}--`;

  return workspaceFetch<DriveFileItem>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  const safeFileId = encodeURIComponent(fileId.trim());
  await workspaceFetch<void>(
    `https://www.googleapis.com/drive/v3/files/${safeFileId}`,
    accessToken,
    { method: 'DELETE' }
  );
}

// --- Gmail ---
export async function listGmailMessages(accessToken: string): Promise<GmailMessageSummary[]> {
  const listRes = await workspaceFetch<{ messages?: Array<{ id: string; threadId: string }> }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10',
    accessToken
  );
  const refs = listRes.messages ?? [];
  const details = await Promise.all(
    refs.map(async (ref) => {
      const safeId = encodeURIComponent(ref.id.trim());
      const msg = await workspaceFetch<{
        id: string;
        threadId: string;
        snippet?: string;
        payload?: { headers?: Array<{ name: string; value: string }> };
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${safeId}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        accessToken
      );
      const headers = msg.payload?.headers ?? [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
      return {
        id: msg.id,
        threadId: msg.threadId,
        subject: getHeader('Subject') || '(No subject)',
        from: getHeader('From') || 'Unknown sender',
        date: getHeader('Date') || '',
        snippet: msg.snippet ?? '',
      };
    })
  );
  return details;
}

export async function sendGmailMessage(
  accessToken: string,
  to: string,
  subject: string,
  bodyText: string
): Promise<{ id: string }> {
  const cleanTo = to.replace(/[\r\n]+/g, ' ').trim();
  const cleanSubject = subject.replace(/[\r\n]+/g, ' ').trim();
  const rawEmail = [
    `To: ${cleanTo}`,
    `Subject: ${cleanSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    bodyText,
  ].join('\r\n');

  return workspaceFetch<{ id: string }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ raw: encodeBase64Url(rawEmail) }),
    }
  );
}

export async function trashGmailMessage(accessToken: string, messageId: string): Promise<void> {
  const safeId = encodeURIComponent(messageId.trim());
  await workspaceFetch<unknown>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${safeId}/trash`,
    accessToken,
    { method: 'POST' }
  );
}

// --- Google Tasks ---
export async function listTaskLists(accessToken: string): Promise<TaskListItem[]> {
  const data = await workspaceFetch<{ items?: TaskListItem[] }>(
    'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=20',
    accessToken
  );
  return data.items ?? [];
}

export async function listTasks(accessToken: string, taskListId: string): Promise<TaskItem[]> {
  const safeListId = encodeURIComponent(taskListId.trim());
  const data = await workspaceFetch<{ items?: TaskItem[] }>(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks?showCompleted=true&maxResults=30`,
    accessToken
  );
  return data.items ?? [];
}

export async function createTask(
  accessToken: string,
  taskListId: string,
  title: string,
  notes?: string
): Promise<TaskItem> {
  const safeListId = encodeURIComponent(taskListId.trim());
  return workspaceFetch<TaskItem>(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ title: title.trim(), notes: notes?.trim() || undefined }),
    }
  );
}

export async function toggleTaskStatus(
  accessToken: string,
  taskListId: string,
  task: TaskItem
): Promise<TaskItem> {
  const safeListId = encodeURIComponent(taskListId.trim());
  const safeTaskId = encodeURIComponent(task.id.trim());
  const nextStatus = task.status === 'completed' ? 'needsAction' : 'completed';
  return workspaceFetch<TaskItem>(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks/${safeTaskId}`,
    accessToken,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: nextStatus,
        completed: nextStatus === 'completed' ? new Date().toISOString() : null,
      }),
    }
  );
}

export async function deleteTask(
  accessToken: string,
  taskListId: string,
  taskId: string
): Promise<void> {
  const safeListId = encodeURIComponent(taskListId.trim());
  const safeTaskId = encodeURIComponent(taskId.trim());
  await workspaceFetch<void>(
    `https://tasks.googleapis.com/tasks/v1/lists/${safeListId}/tasks/${safeTaskId}`,
    accessToken,
    { method: 'DELETE' }
  );
}

// --- Google Meet ---
export async function createMeetSpace(
  accessToken: string,
  accessType: 'OPEN' | 'TRUSTED' | 'RESTRICTED' = 'TRUSTED'
): Promise<MeetSpaceRecord> {
  return workspaceFetch<MeetSpaceRecord>('https://meet.googleapis.com/v2/spaces', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      config: { accessType },
    }),
  });
}

export async function getMeetSpace(
  accessToken: string,
  spaceNameOrCode: string
): Promise<MeetSpaceRecord> {
  const trimmed = spaceNameOrCode.trim();
  const normalized = trimmed.startsWith('spaces/') ? trimmed.slice('spaces/'.length) : trimmed;
  const safeCode = encodeURIComponent(normalized);
  return workspaceFetch<MeetSpaceRecord>(
    `https://meet.googleapis.com/v2/spaces/${safeCode}`,
    accessToken
  );
}

// --- Google Classroom ---
export async function listClassroomCourses(accessToken: string): Promise<ClassroomCourse[]> {
  const data = await workspaceFetch<{ courses?: ClassroomCourse[] }>(
    'https://classroom.googleapis.com/v1/courses?pageSize=20',
    accessToken
  );
  return data.courses ?? [];
}

export async function listCourseWork(
  accessToken: string,
  courseId: string
): Promise<ClassroomCourseWorkItem[]> {
  const safeCourseId = encodeURIComponent(courseId.trim());
  const data = await workspaceFetch<{ courseWork?: ClassroomCourseWorkItem[] }>(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/courseWork?pageSize=20`,
    accessToken
  );
  return data.courseWork ?? [];
}

export async function createCourseAnnouncement(
  accessToken: string,
  courseId: string,
  text: string
): Promise<{ id: string; text: string }> {
  const safeCourseId = encodeURIComponent(courseId.trim());
  return workspaceFetch<{ id: string; text: string }>(
    `https://classroom.googleapis.com/v1/courses/${safeCourseId}/announcements`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ text: text.trim() }),
    }
  );
}

// --- Google Forms ---
export async function createGoogleForm(
  accessToken: string,
  title: string
): Promise<GoogleFormSummary> {
  return workspaceFetch<GoogleFormSummary>('https://forms.googleapis.com/v1/forms', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      info: {
        title: title.trim(),
        documentTitle: title.trim(),
      },
    }),
  });
}

export async function getGoogleForm(
  accessToken: string,
  formId: string
): Promise<GoogleFormSummary> {
  const safeFormId = encodeURIComponent(formId.trim());
  return workspaceFetch<GoogleFormSummary>(
    `https://forms.googleapis.com/v1/forms/${safeFormId}`,
    accessToken
  );
}

export async function listFormResponses(
  accessToken: string,
  formId: string
): Promise<GoogleFormResponseItem[]> {
  const safeFormId = encodeURIComponent(formId.trim());
  const data = await workspaceFetch<{ responses?: GoogleFormResponseItem[] }>(
    `https://forms.googleapis.com/v1/forms/${safeFormId}/responses`,
    accessToken
  );
  return data.responses ?? [];
}

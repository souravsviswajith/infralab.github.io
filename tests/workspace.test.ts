import { describe, expect, it, vi } from 'vitest';
import { getGoogleForm, listDriveFiles, listGmailMessages } from '../src/lib/workspaceClient.ts';
import { WORKSPACE_SCOPES } from '../src/lib/firebase.ts';

describe('Google Workspace Integration Configuration & Client Safety', () => {
  it('registers Drive, Gmail, Classroom, Meet, Forms, Picker, and Tasks scopes while excluding enterprise-only Keep scopes', () => {
    expect(WORKSPACE_SCOPES).toContain('https://www.googleapis.com/auth/drive');
    expect(WORKSPACE_SCOPES).toContain('https://www.googleapis.com/auth/drive.file');
    expect(WORKSPACE_SCOPES).toContain('https://www.googleapis.com/auth/drive.metadata.readonly');
    expect(WORKSPACE_SCOPES).toContain('https://www.googleapis.com/auth/gmail.readonly');
    expect(WORKSPACE_SCOPES).toContain('https://www.googleapis.com/auth/gmail.send');
    expect(WORKSPACE_SCOPES).toContain('https://www.googleapis.com/auth/classroom.courses.readonly');
    expect(WORKSPACE_SCOPES).toContain('https://www.googleapis.com/auth/meetings.space.created');
    expect(WORKSPACE_SCOPES).toContain('https://www.googleapis.com/auth/forms.body');
    expect(WORKSPACE_SCOPES).toContain('https://www.googleapis.com/auth/tasks');
    expect(WORKSPACE_SCOPES).not.toContain('https://www.googleapis.com/auth/keep');
    expect(WORKSPACE_SCOPES).not.toContain('https://www.googleapis.com/auth/keep.readonly');
  });

  it('sanitizes dynamic resource IDs and sends Bearer Authorization headers', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ formId: 'abc/def', files: [], messages: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await getGoogleForm('tok-123', 'form../bad');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://forms.googleapis.com/v1/forms/form..%2Fbad',
      expect.objectContaining({
        headers: expect.any(Headers),
      })
    );
    const callHeaders = fetchMock.mock.calls[0][1].headers as Headers;
    expect(callHeaders.get('Authorization')).toBe('Bearer tok-123');

    await listDriveFiles('tok-123');
    await listGmailMessages('tok-123');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    vi.unstubAllGlobals();
  });
});

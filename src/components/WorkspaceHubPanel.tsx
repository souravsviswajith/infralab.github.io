import React, { useCallback, useEffect, useState } from 'react';
import type { AuthoritativeSimulationState } from '@infralab/domain-models';
import {
  CheckSquare,
  ExternalLink,
  FileText,
  FolderOpen,
  GraduationCap,
  Mail,
  NotebookPen,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  Video,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { GoogleSignInButton } from './GoogleSignInButton.tsx';
import {
  createCourseAnnouncement,
  createGoogleForm,
  createMeetSpace,
  createTask,
  deleteDriveFile,
  deleteTask,
  getGoogleForm,
  getMeetSpace,
  listClassroomCourses,
  listCourseWork,
  listDriveFiles,
  listFormResponses,
  listGmailMessages,
  listTaskLists,
  listTasks,
  sendGmailMessage,
  toggleTaskStatus,
  trashGmailMessage,
  uploadMarkdownToDrive,
  type ClassroomCourse,
  type ClassroomCourseWorkItem,
  type DriveFileItem,
  type GmailMessageSummary,
  type GoogleFormResponseItem,
  type GoogleFormSummary,
  type MeetSpaceRecord,
  type TaskItem,
  type TaskListItem,
} from '../lib/workspaceClient.ts';

declare global {
  interface Window {
    gapi?: {
      load: (api: string, callback: () => void) => void;
    };
    google?: {
      picker?: {
        PickerBuilder: new () => {
          addView: (view: unknown) => any;
          setOAuthToken: (token: string) => any;
          setCallback: (cb: (data: any) => void) => any;
          setOrigin: (origin: string) => any;
          build: () => { setVisible: (visible: boolean) => void };
        };
        ViewId: { DOCS: unknown };
        Action: { PICKED: string };
      };
    };
  }
}

interface WorkspaceHubPanelProps {
  snapshot: AuthoritativeSimulationState;
  onOpenNotebook: () => void;
}

type WorkspaceTab = 'drive' | 'gmail' | 'tasks' | 'meet' | 'classroom' | 'forms' | 'keep';

interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

export const WorkspaceHubPanel: React.FC<WorkspaceHubPanelProps> = ({
  snapshot,
  onOpenNotebook,
}) => {
  const { user, workspaceAccessToken, needsWorkspaceAuth, authError, signInWithGoogle, clearWorkspaceToken } =
    useAuth();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('drive');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingConfirmation | null>(null);

  // Drive & Picker state
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [pickedFiles, setPickedFiles] = useState<Array<{ id: string; name: string; url?: string; mimeType?: string }>>([]);

  // Gmail state
  const [gmailMessages, setGmailMessages] = useState<GmailMessageSummary[]>([]);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState(
    `[InfraLab v${snapshot.stateVersion}] Simulated Infrastructure Status Report`
  );
  const [emailBody, setEmailBody] = useState('');

  // Tasks state
  const [taskLists, setTaskLists] = useState<TaskListItem[]>([]);
  const [selectedListId, setSelectedListId] = useState<string>('');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');

  // Meet state
  const [meetSpaces, setMeetSpaces] = useState<MeetSpaceRecord[]>([]);
  const [meetLookupCode, setMeetLookupCode] = useState('');
  const [meetAccessType, setMeetAccessType] = useState<'OPEN' | 'TRUSTED' | 'RESTRICTED'>('TRUSTED');

  // Classroom state
  const [courses, setCourses] = useState<ClassroomCourse[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [courseWork, setCourseWork] = useState<ClassroomCourseWorkItem[]>([]);
  const [announcementText, setAnnouncementText] = useState('');

  // Forms state
  const [newFormTitle, setNewFormTitle] = useState(
    `InfraLab Practical Assessment (v${snapshot.stateVersion})`
  );
  const [inspectFormId, setInspectFormId] = useState('');
  const [activeForm, setActiveForm] = useState<GoogleFormSummary | null>(null);
  const [formResponses, setFormResponses] = useState<GoogleFormResponseItem[]>([]);

  useEffect(() => {
    if (user?.email && !emailTo) {
      setEmailTo(user.email);
    }
  }, [user?.email, emailTo]);

  useEffect(() => {
    const openIncidents = snapshot.domains.cybersecurity.incidents.filter((i) => i.status !== 'resolved');
    const unackedAlerts = snapshot.domains.observability.alerts.filter((a) => !a.acknowledged);
    setEmailBody(
      [
        `InfraLab Simulated Environment Snapshot (stateVersion ${snapshot.stateVersion}, tick ${snapshot.clock.tickCount})`,
        `Execution Mode: ${snapshot.executionMode}`,
        `Healthy Nodes: ${snapshot.domains.infrastructure.nodes.filter((n) => n.health === 'healthy').length}/${snapshot.domains.infrastructure.nodes.length}`,
        `Unacknowledged Alerts: ${unackedAlerts.length}`,
        `Open Security Incidents: ${openIncidents.length}`,
      ].join('\n')
    );
  }, [snapshot.stateVersion, snapshot.clock.tickCount]);

  const handleApiError = useCallback(
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Google Workspace request failed.';
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        clearWorkspaceToken();
        setErrorBanner('Your Google Workspace access token expired. Click Sign in with Google to reconnect.');
      } else {
        setErrorBanner(msg);
      }
    },
    [clearWorkspaceToken]
  );

  const runWithStatus = async (fn: () => Promise<void>, successMessage?: string) => {
    setBusy(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      await fn();
      if (successMessage) setStatusBanner(successMessage);
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusy(false);
    }
  };

  // --- Data Loaders ---
  const loadDrive = useCallback(async () => {
    if (!workspaceAccessToken) return;
    await runWithStatus(async () => {
      const files = await listDriveFiles(workspaceAccessToken);
      setDriveFiles(files);
    });
  }, [workspaceAccessToken]);

  const loadGmail = useCallback(async () => {
    if (!workspaceAccessToken) return;
    await runWithStatus(async () => {
      const msgs = await listGmailMessages(workspaceAccessToken);
      setGmailMessages(msgs);
    });
  }, [workspaceAccessToken]);

  const loadTasksData = useCallback(
    async (listIdOverride?: string) => {
      if (!workspaceAccessToken) return;
      await runWithStatus(async () => {
        const lists = await listTaskLists(workspaceAccessToken);
        setTaskLists(lists);
        const targetId = listIdOverride || selectedListId || lists[0]?.id || '';
        setSelectedListId(targetId);
        if (targetId) {
          const items = await listTasks(workspaceAccessToken, targetId);
          setTasks(items);
        }
      });
    },
    [workspaceAccessToken, selectedListId]
  );

  const loadCourses = useCallback(async () => {
    if (!workspaceAccessToken) return;
    await runWithStatus(async () => {
      const list = await listClassroomCourses(workspaceAccessToken);
      setCourses(list);
      const targetCourseId = selectedCourseId || list[0]?.id || '';
      setSelectedCourseId(targetCourseId);
      if (targetCourseId) {
        const cw = await listCourseWork(workspaceAccessToken, targetCourseId);
        setCourseWork(cw);
      }
    });
  }, [workspaceAccessToken, selectedCourseId]);

  useEffect(() => {
    if (!workspaceAccessToken) return;
    if (activeTab === 'drive' && driveFiles.length === 0) void loadDrive();
    if (activeTab === 'gmail' && gmailMessages.length === 0) void loadGmail();
    if (activeTab === 'tasks' && taskLists.length === 0) void loadTasksData();
    if (activeTab === 'classroom' && courses.length === 0) void loadCourses();
  }, [activeTab, workspaceAccessToken]);

  // --- Google Picker ---
  const handleOpenGooglePicker = () => {
    if (!workspaceAccessToken) return;
    setErrorBanner(null);
    if (!window.gapi) {
      setErrorBanner('Google Picker script is still loading. Try again in a moment.');
      return;
    }

    window.gapi.load('picker', () => {
      if (!window.google?.picker) {
        setErrorBanner('Google Picker API failed to initialize.');
        return;
      }
      const pickerOrigin =
        window.location.ancestorOrigins && window.location.ancestorOrigins.length > 0
          ? window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1]
          : window.location.origin;

      const picker = new window.google.picker.PickerBuilder()
        .addView(window.google.picker.ViewId.DOCS)
        .setOAuthToken(workspaceAccessToken)
        .setOrigin(pickerOrigin)
        .setCallback((data: any) => {
          if (data?.action === window.google?.picker?.Action.PICKED && Array.isArray(data.docs)) {
            setPickedFiles(
              data.docs.map((doc: any) => ({
                id: String(doc.id),
                name: String(doc.name || 'Selected File'),
                url: doc.url ? String(doc.url) : undefined,
                mimeType: doc.mimeType ? String(doc.mimeType) : undefined,
              }))
            );
            setStatusBanner(`Selected ${data.docs.length} file(s) via Google Picker.`);
          }
        })
        .build();
      picker.setVisible(true);
    });
  };

  const confirmAndRun = async () => {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);
    await action.onConfirm();
  };

  const exportRunbookMarkdown = () => {
    const { documentation, infrastructure, observability, cybersecurity } = snapshot.domains;
    return [
      `# InfraLab Simulation Architecture Report (v${snapshot.stateVersion})`,
      '',
      `- Lab ID: \`${snapshot.labId}\``,
      `- Execution Mode: \`${snapshot.executionMode}\``,
      `- Simulation Tick: \`${snapshot.clock.tickCount}\``,
      `- Nodes: ${infrastructure.nodes.length} | Links: ${infrastructure.links.length}`,
      `- Active Alerts: ${observability.alerts.filter((a) => !a.acknowledged).length}`,
      `- Open SIEM Incidents: ${cybersecurity.incidents.filter((i) => i.status !== 'resolved').length}`,
      '',
      '## Live Topology (Mermaid)',
      '```mermaid',
      documentation.architectureMermaid,
      '```',
    ].join('\n');
  };

  return (
    <div className="space-y-6">
      {/* Workspace Header & Auth Status */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Google Workspace Integrations
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Connect Drive, Google Picker, Gmail, Tasks, Meet, Classroom, and Forms directly from your
            browser using in-memory OAuth credentials.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {needsWorkspaceAuth ? (
            <GoogleSignInButton
              onClick={() => void signInWithGoogle()}
              label={user ? 'Authorize Workspace Session' : 'Sign in with Google'}
            />
          ) : (
            <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              <span>Connected as {user?.email || user?.displayName}</span>
            </div>
          )}
        </div>
      </div>

      {(authError || errorBanner) && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div>{errorBanner || authError}</div>
        </div>
      )}

      {statusBanner && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusBanner}
        </div>
      )}

      {/* Workspace Service Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {(
          [
            ['drive', 'Drive & Picker', FolderOpen],
            ['gmail', 'Gmail', Mail],
            ['tasks', 'Google Tasks', CheckSquare],
            ['meet', 'Google Meet', Video],
            ['classroom', 'Classroom', GraduationCap],
            ['forms', 'Google Forms', FileText],
            ['keep', 'Google Keep', NotebookPen],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              activeTab === key
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {needsWorkspaceAuth && activeTab !== 'keep' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-8 text-center space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Google Workspace Sign-In Required
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
            For security, Google Workspace access tokens are held strictly in memory and cleared on
            page reload or sign-out. Sign in with Google to grant access for this session.
          </p>
          <div className="flex justify-center">
            <GoogleSignInButton onClick={() => void signInWithGoogle()} />
          </div>
        </div>
      ) : (
        <>
          {/* 1. DRIVE & PICKER */}
          {activeTab === 'drive' && workspaceAccessToken && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Google Drive Files
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleOpenGooglePicker}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-cyan-500/50 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/10 whitespace-nowrap"
                    >
                      Open Google Picker
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void loadDrive()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Refresh</span>
                    </button>
                  </div>
                </div>

                {driveFiles.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No files loaded yet. Click Refresh or export an InfraLab runbook.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {driveFiles.map((file) => (
                      <div
                        key={file.id}
                        className="py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {file.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {file.mimeType}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {file.webViewLink && (
                            <a
                              href={file.webViewLink}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="Open in Drive"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setPendingAction({
                                title: 'Delete File from Google Drive?',
                                description: `Permanently delete "${file.name}" (${file.id}) from your Google Drive? This action cannot be undone.`,
                                confirmLabel: 'Delete File',
                                destructive: true,
                                onConfirm: async () => {
                                  await runWithStatus(async () => {
                                    await deleteDriveFile(workspaceAccessToken, file.id);
                                    setDriveFiles((prev) => prev.filter((f) => f.id !== file.id));
                                  }, `Deleted "${file.name}" from Google Drive.`);
                                },
                              })
                            }
                            className="p-1.5 rounded border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                            title="Delete file"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 space-y-5">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-3">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Export Architecture Runbook to Drive
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Save the current simulated topology Mermaid diagram and alert summary (v
                    {snapshot.stateVersion}) as a Markdown file in Google Drive.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const filename = `infralab-runbook-v${snapshot.stateVersion}.md`;
                      setPendingAction({
                        title: 'Create File in Google Drive?',
                        description: `Upload "${filename}" containing the current simulated architecture snapshot to your Google Drive?`,
                        confirmLabel: 'Upload Runbook',
                        onConfirm: async () => {
                          await runWithStatus(async () => {
                            const created = await uploadMarkdownToDrive(
                              workspaceAccessToken,
                              filename,
                              exportRunbookMarkdown()
                            );
                            setDriveFiles((prev) => [created, ...prev]);
                          }, `Uploaded "${filename}" to Google Drive.`);
                        },
                      });
                    }}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500"
                  >
                    Export Runbook (v{snapshot.stateVersion})
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-3">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Google Picker Selection
                  </h4>
                  {pickedFiles.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Click "Open Google Picker" to select Drive files securely without exposing full
                      folder trees.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {pickedFiles.map((pf) => (
                        <div
                          key={pf.id}
                          className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{pf.name}</div>
                            <div className="text-[11px] font-mono text-slate-500 truncate">
                              {pf.mimeType || pf.id}
                            </div>
                          </div>
                          {pf.url && (
                            <a
                              href={pf.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-cyan-600 dark:text-cyan-400 hover:underline shrink-0"
                            >
                              Open
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. GMAIL */}
          {activeTab === 'gmail' && workspaceAccessToken && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Recent Gmail Messages
                  </h3>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void loadGmail()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>

                {gmailMessages.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No messages loaded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {gmailMessages.map((msg) => (
                      <div key={msg.id} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {msg.subject}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            From: {msg.from}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                            {msg.snippet}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAction({
                              title: 'Move Email to Trash?',
                              description: `Move message "${msg.subject}" from ${msg.from} to Gmail Trash?`,
                              confirmLabel: 'Move to Trash',
                              destructive: true,
                              onConfirm: async () => {
                                await runWithStatus(async () => {
                                  await trashGmailMessage(workspaceAccessToken, msg.id);
                                  setGmailMessages((prev) => prev.filter((m) => m.id !== msg.id));
                                }, `Moved "${msg.subject}" to Gmail Trash.`);
                              },
                            })
                          }
                          className="p-1.5 rounded border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 shrink-0"
                          title="Move to Trash"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-3">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Send Simulated Lab Report via Gmail
                </h4>
                <div className="space-y-2.5">
                  <input
                    type="email"
                    value={emailTo}
                    onChange={(e) => setEmailTo(e.target.value)}
                    placeholder="Recipient email"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    type="text"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    placeholder="Email subject"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <textarea
                    rows={6}
                    value={emailBody}
                    onChange={(e) => setEmailBody(e.target.value)}
                    className="w-full p-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={busy || !emailTo.trim() || !emailSubject.trim()}
                    onClick={() =>
                      setPendingAction({
                        title: 'Send Email via Gmail?',
                        description: `Send email with subject "${emailSubject.trim()}" to ${emailTo.trim()} from your Gmail account?`,
                        confirmLabel: 'Send Email',
                        onConfirm: async () => {
                          await runWithStatus(async () => {
                            await sendGmailMessage(
                              workspaceAccessToken,
                              emailTo.trim(),
                              emailSubject.trim(),
                              emailBody
                            );
                            await loadGmail();
                          }, `Sent email to ${emailTo.trim()}.`);
                        },
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Report</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 3. GOOGLE TASKS */}
          {activeTab === 'tasks' && workspaceAccessToken && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Google Tasks Remediation Tracker
                  </h3>
                  {taskLists.length > 0 && (
                    <select
                      value={selectedListId}
                      onChange={(e) => {
                        setSelectedListId(e.target.value);
                        void loadTasksData(e.target.value);
                      }}
                      className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {taskLists.map((tl) => (
                        <option key={tl.id} value={tl.id}>
                          {tl.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void loadTasksData()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="New remediation or lab follow-up task..."
                  className="flex-1 min-w-[240px] px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
                <button
                  type="button"
                  disabled={busy || !selectedListId || !newTaskTitle.trim()}
                  onClick={() =>
                    setPendingAction({
                      title: 'Create Google Task?',
                      description: `Add task "${newTaskTitle.trim()}" to your Google Tasks list?`,
                      confirmLabel: 'Create Task',
                      onConfirm: async () => {
                        await runWithStatus(async () => {
                          const created = await createTask(
                            workspaceAccessToken,
                            selectedListId,
                            newTaskTitle.trim(),
                            `Created from InfraLab simulation v${snapshot.stateVersion}`
                          );
                          setTasks((prev) => [created, ...prev]);
                          setNewTaskTitle('');
                        }, 'Task added to Google Tasks.');
                      },
                    })
                  }
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  Add Task
                </button>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {tasks.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({
                          title: 'Update Google Task Status?',
                          description: `Mark "${t.title}" as ${t.status === 'completed' ? 'incomplete' : 'completed'}?`,
                          confirmLabel: 'Update Task',
                          onConfirm: async () => {
                            await runWithStatus(async () => {
                              const updated = await toggleTaskStatus(
                                workspaceAccessToken,
                                selectedListId,
                                t
                              );
                              setTasks((prev) =>
                                prev.map((item) => (item.id === updated.id ? updated : item))
                              );
                            }, `Updated task "${t.title}".`);
                          },
                        })
                      }
                      className="text-left flex items-center gap-2 min-w-0"
                    >
                      <span
                        className={`font-mono text-[11px] px-2 py-0.5 rounded border ${
                          t.status === 'completed'
                            ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                            : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {t.status === 'completed' ? 'DONE' : 'TODO'}
                      </span>
                      <span
                        className={
                          t.status === 'completed'
                            ? 'line-through text-slate-400 truncate'
                            : 'text-slate-900 dark:text-slate-100 truncate'
                        }
                      >
                        {t.title}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({
                          title: 'Delete Google Task?',
                          description: `Permanently delete task "${t.title}" from Google Tasks?`,
                          confirmLabel: 'Delete Task',
                          destructive: true,
                          onConfirm: async () => {
                            await runWithStatus(async () => {
                              await deleteTask(workspaceAccessToken, selectedListId, t.id);
                              setTasks((prev) => prev.filter((item) => item.id !== t.id));
                            }, `Deleted task "${t.title}".`);
                          },
                        })
                      }
                      className="p-1.5 rounded border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. GOOGLE MEET */}
          {activeTab === 'meet' && workspaceAccessToken && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Create Incident War-Room or Lab Study Meet
                </h3>
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={meetAccessType}
                    onChange={(e) =>
                      setMeetAccessType(e.target.value as 'OPEN' | 'TRUSTED' | 'RESTRICTED')
                    }
                    className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="TRUSTED">Trusted Org Access</option>
                    <option value="OPEN">Open Access</option>
                    <option value="RESTRICTED">Restricted (Invited Only)</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setPendingAction({
                        title: 'Create Google Meet Space?',
                        description: `Create a new Google Meet conference space with ${meetAccessType} access settings?`,
                        confirmLabel: 'Create Meet Space',
                        onConfirm: async () => {
                          await runWithStatus(async () => {
                            const space = await createMeetSpace(
                              workspaceAccessToken,
                              meetAccessType
                            );
                            setMeetSpaces((prev) => [space, ...prev]);
                          }, 'Created new Google Meet space.');
                        },
                      })
                    }
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500"
                  >
                    Create Meet Space
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
                  <input
                    type="text"
                    value={meetLookupCode}
                    onChange={(e) => setMeetLookupCode(e.target.value)}
                    placeholder="Lookup space code (e.g., abc-mnop-xyz)"
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <button
                    type="button"
                    disabled={busy || !meetLookupCode.trim()}
                    onClick={() =>
                      void runWithStatus(async () => {
                        const space = await getMeetSpace(workspaceAccessToken, meetLookupCode);
                        setMeetSpaces((prev) => [
                          space,
                          ...prev.filter((s) => s.name !== space.name),
                        ]);
                      }, 'Fetched Meet space details.')
                    }
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Lookup
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-3">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Active Meet Spaces
                </h4>
                {meetSpaces.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Create or look up a Google Meet space to view its meeting link and code.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {meetSpaces.map((sp) => (
                      <div
                        key={sp.name}
                        className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {sp.meetingCode || sp.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {sp.meetingUri}
                          </div>
                        </div>
                        <a
                          href={sp.meetingUri}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 shrink-0"
                        >
                          <span>Join</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 5. GOOGLE CLASSROOM */}
          {activeTab === 'classroom' && workspaceAccessToken && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Google Classroom Courses
                  </h3>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void loadCourses()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>

                {courses.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No Google Classroom courses returned for this account.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {courses.map((c) => (
                      <div
                        key={c.id}
                        onClick={() => {
                          setSelectedCourseId(c.id);
                          void runWithStatus(async () => {
                            const cw = await listCourseWork(workspaceAccessToken, c.id);
                            setCourseWork(cw);
                          });
                        }}
                        className={`p-3 rounded-lg border cursor-pointer flex items-center justify-between gap-2 text-xs ${
                          selectedCourseId === c.id
                            ? 'border-cyan-500 bg-cyan-500/10'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{c.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {c.section || c.courseState || c.id}
                          </div>
                        </div>
                        {c.alternateLink && (
                          <a
                            href={c.alternateLink}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-cyan-600 dark:text-cyan-400 hover:underline shrink-0"
                          >
                            Open
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Coursework & Announcements
                </h4>
                {courseWork.length > 0 && (
                  <div className="space-y-1.5 text-xs">
                    {courseWork.map((cw) => (
                      <div
                        key={cw.id}
                        className="p-2 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                      >
                        <span className="truncate">{cw.title}</span>
                        <span className="font-mono text-[11px] text-slate-500">{cw.state}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <textarea
                    rows={3}
                    value={announcementText}
                    onChange={(e) => setAnnouncementText(e.target.value)}
                    placeholder="Post an InfraLab lab announcement to the selected course..."
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <button
                    type="button"
                    disabled={busy || !selectedCourseId || !announcementText.trim()}
                    onClick={() =>
                      setPendingAction({
                        title: 'Post Google Classroom Announcement?',
                        description: `Publish this announcement to course ${selectedCourseId}? Students in the class will see it immediately.`,
                        confirmLabel: 'Publish Announcement',
                        onConfirm: async () => {
                          await runWithStatus(async () => {
                            await createCourseAnnouncement(
                              workspaceAccessToken,
                              selectedCourseId,
                              announcementText.trim()
                            );
                            setAnnouncementText('');
                          }, 'Announcement posted to Google Classroom.');
                        },
                      })
                    }
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 disabled:opacity-50"
                  >
                    Post Announcement
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 6. GOOGLE FORMS */}
          {activeTab === 'forms' && workspaceAccessToken && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Create or Inspect Google Forms
                </h3>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newFormTitle}
                    onChange={(e) => setNewFormTitle(e.target.value)}
                    placeholder="New Lab Assessment Form title"
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <button
                    type="button"
                    disabled={busy || !newFormTitle.trim()}
                    onClick={() =>
                      setPendingAction({
                        title: 'Create New Google Form?',
                        description: `Create a new Google Form titled "${newFormTitle.trim()}" in your account?`,
                        confirmLabel: 'Create Form',
                        onConfirm: async () => {
                          await runWithStatus(async () => {
                            const form = await createGoogleForm(
                              workspaceAccessToken,
                              newFormTitle.trim()
                            );
                            setActiveForm(form);
                            setInspectFormId(form.formId);
                            setFormResponses([]);
                          }, `Created Google Form "${newFormTitle.trim()}".`);
                        },
                      })
                    }
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 whitespace-nowrap"
                  >
                    Create Form
                  </button>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <input
                    type="text"
                    value={inspectFormId}
                    onChange={(e) => setInspectFormId(e.target.value)}
                    placeholder="Paste existing Google Form ID"
                    className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <button
                    type="button"
                    disabled={busy || !inspectFormId.trim()}
                    onClick={() =>
                      void runWithStatus(async () => {
                        const [form, resps] = await Promise.all([
                          getGoogleForm(workspaceAccessToken, inspectFormId),
                          listFormResponses(workspaceAccessToken, inspectFormId),
                        ]);
                        setActiveForm(form);
                        setFormResponses(resps);
                      }, 'Loaded Google Form and responses.')
                    }
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Load Form
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-3">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Form Details & Responses
                </h4>
                {!activeForm ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Create a new lab assessment form or load an existing Form ID to inspect
                    questions and submissions.
                  </p>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {activeForm.info?.title || activeForm.formId}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      Form ID: {activeForm.formId} · Responses: {formResponses.length}
                    </div>
                    {activeForm.responderUri && (
                      <a
                        href={activeForm.responderUri}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-cyan-600 dark:text-cyan-400 hover:underline"
                      >
                        <span>Open Responder Form</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 7. GOOGLE KEEP */}
          {activeTab === 'keep' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-6 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Google Keep API Enterprise Scope Notice
              </h3>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Google restricts the Google Keep API (<code>keep.googleapis.com</code>) to
                enterprise Google Workspace administrators using domain-wide delegation service
                accounts, so consumer Google Sign-In OAuth popups cannot authorize Keep scopes
                directly in the browser.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onOpenNotebook}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500"
                >
                  Open InfraLab Cloud Notebook
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('drive')}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Export Notes to Google Drive
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Mandatory Explicit Confirmation Modal */}
      {pendingAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {pendingAction.title}
            </h3>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {pendingAction.description}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmAndRun()}
                className={`px-4 py-1.5 text-xs font-medium rounded-lg text-white ${
                  pendingAction.destructive
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-cyan-600 hover:bg-cyan-500'
                }`}
              >
                {pendingAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

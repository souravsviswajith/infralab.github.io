import React, { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import type { AuthoritativeSimulationState } from '@infralab/domain-models';
import { useAuth } from '../context/AuthContext.tsx';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';

interface LearnerWorkspaceProps {
  snapshot: AuthoritativeSimulationState;
  onDispatchCommand: (
    commandType: string,
    payload?: Record<string, unknown>
  ) => Promise<{ accepted: boolean; error?: string }>;
  onRestoredSnapshot: () => Promise<void>;
}

interface LocalNote {
  id: string;
  title: string;
  markdown: string;
  tags: string[];
  stateVersion: number;
  synced: boolean;
}

interface CheckpointRecord {
  id: number;
  title: string;
  description: string;
  stateVersion: number;
  createdAt: string;
}

const LOCAL_STORAGE_KEY = 'infralab.notebooks.v1';

const DEFAULT_NOTE: LocalNote = {
  id: 'note-lab-architecture',
  title: 'Multi-Region Mesh Troubleshooting Log',
  markdown:
    '# InfraLab Lab Notes\n\n- Observe how `link-cp-db` partition surfaces ERROR spans in OpenTelemetry.\n- Use `kubectl scale deployment/api-gateway --replicas=3` to verify reconciliation.',
  tags: ['kubernetes', 'observability'],
  stateVersion: 1,
  synced: false,
};

export const LearnerWorkspace: React.FC<LearnerWorkspaceProps> = ({
  snapshot,
  onDispatchCommand,
  onRestoredSnapshot,
}) => {
  const { user, getIdToken, signInWithGoogle } = useAuth();
  const [activeTab, setActiveTab] = useState<'labs' | 'docs' | 'notebook' | 'checkpoints'>('labs');

  // Local-first Notebook state
  const [notes, setNotes] = useState<LocalNote[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LocalNote[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore invalid storage
    }
    return [DEFAULT_NOTE];
  });
  const [selectedNoteId, setSelectedNoteId] = useState<string>(notes[0]?.id ?? DEFAULT_NOTE.id);
  const [noteStatus, setNoteStatus] = useState<string | null>(null);

  // Cloud SQL Checkpoints state
  const [checkpoints, setCheckpoints] = useState<CheckpointRecord[]>([]);
  const [checkpointTitle, setCheckpointTitle] = useState('');
  const [checkpointNotice, setCheckpointNotice] = useState<string | null>(null);
  const [progressNotice, setProgressNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(notes));
    } catch {
      // ignore storage quota
    }
  }, [notes]);

  // Load Firestore notebooks when signed in
  useEffect(() => {
    if (!user) return;
    let active = true;
    const loadRemoteNotes = async () => {
      try {
        const q = query(
          collection(db, 'notebooks'),
          where('ownerId', '==', user.uid),
          limit(50)
        );
        const snap = await getDocs(q);
        if (!active || snap.empty) return;
        const remoteNotes: LocalNote[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            title: String(data.title ?? 'Untitled Note'),
            markdown: String(data.markdown ?? ''),
            tags: Array.isArray(data.tags) ? data.tags.map(String).slice(0, 10) : [],
            stateVersion: Number(data.stateVersion ?? 1),
            synced: true,
          };
        });
        setNotes((prev) => {
          const merged = [...remoteNotes];
          for (const local of prev) {
            if (!merged.some((r) => r.id === local.id)) merged.push(local);
          }
          return merged;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'notebooks');
      }
    };
    void loadRemoteNotes().catch((err) => {
      setNoteStatus(err instanceof Error ? err.message : 'Unable to sync notes.');
    });
    return () => {
      active = false;
    };
  }, [user]);

  // Load Cloud SQL checkpoints when signed in
  const loadCheckpoints = async () => {
    const token = await getIdToken();
    if (!token) return;
    try {
      const res = await fetch('/api/checkpoints', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { checkpoints?: CheckpointRecord[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to load checkpoints');
      setCheckpoints(data.checkpoints ?? []);
      setCheckpointNotice(null);
    } catch (err) {
      setCheckpointNotice(err instanceof Error ? err.message : 'Unable to load checkpoints.');
    }
  };

  useEffect(() => {
    if (user && activeTab === 'checkpoints') {
      void loadCheckpoints();
    }
  }, [user, activeTab]);

  const activeNote = notes.find((n) => n.id === selectedNoteId) ?? notes[0];
  const { learning, documentation } = snapshot.domains;

  const updateActiveNote = (patch: Partial<LocalNote>) => {
    if (!activeNote) return;
    setNotes((prev) =>
      prev.map((n) => (n.id === activeNote.id ? { ...n, ...patch, synced: false } : n))
    );
  };

  const handleCreateNote = () => {
    const id = `note-${Date.now()}`;
    const next: LocalNote = {
      id,
      title: `Lab Observation v${snapshot.stateVersion}`,
      markdown: `# Lab Observation (stateVersion ${snapshot.stateVersion})\n\nDocument findings here.`,
      tags: ['infralab'],
      stateVersion: snapshot.stateVersion,
      synced: false,
    };
    setNotes((prev) => [next, ...prev]);
    setSelectedNoteId(id);
  };

  const handleSyncNoteToCloud = async () => {
    if (!activeNote) return;
    if (!user) {
      await signInWithGoogle();
      return;
    }
    setNoteStatus('Saving note...');
    try {
      const cleanId = activeNote.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
      const cleanTags = activeNote.tags
        .map((t) => t.trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 10);
      await setDoc(doc(db, 'notebooks', cleanId), {
        id: cleanId,
        ownerId: user.uid,
        title: (activeNote.title.trim() || 'Untitled Note').slice(0, 200),
        markdown: (activeNote.markdown.trim() || 'Empty note').slice(0, 50000),
        tags: cleanTags,
        stateVersion: snapshot.stateVersion,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNotes((prev) =>
        prev.map((n) =>
          n.id === activeNote.id
            ? { ...n, id: cleanId, synced: true, stateVersion: snapshot.stateVersion }
            : n
        )
      );
      setNoteStatus('Synced to cloud notebook.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `notebooks/${activeNote.id}`);
      } catch (wrapped) {
        setNoteStatus(wrapped instanceof Error ? wrapped.message : 'Cloud sync failed.');
      }
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    if (user) {
      try {
        await deleteDoc(doc(db, 'notebooks', noteId));
      } catch {
        // local delete already occurred if note was local-only
      }
    }
  };

  const handleSyncProgress = async () => {
    const token = await getIdToken();
    if (!token) {
      await signInWithGoogle();
      return;
    }
    try {
      const res = await fetch('/api/progress/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Sync failed');
      setProgressNotice('Scenario progress saved.');
    } catch (err) {
      setProgressNotice(err instanceof Error ? err.message : 'Unable to save progress.');
    }
  };

  const handleSaveCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = await getIdToken();
    if (!token) {
      await signInWithGoogle();
      return;
    }
    if (!checkpointTitle.trim()) return;
    try {
      const res = await fetch('/api/checkpoints', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: checkpointTitle.trim(),
          description: `Captured at stateVersion ${snapshot.stateVersion} (tick ${snapshot.clock.tickCount})`,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to save checkpoint');
      setCheckpointTitle('');
      await loadCheckpoints();
    } catch (err) {
      setCheckpointNotice(err instanceof Error ? err.message : 'Unable to save checkpoint.');
    }
  };

  const handleRestoreCheckpoint = async (id: number) => {
    const token = await getIdToken();
    if (!token) return;
    try {
      const res = await fetch(`/api/checkpoints/${id}/restore`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Unable to restore checkpoint');
      await onRestoredSnapshot();
      setCheckpointNotice(`Restored simulation checkpoint #${id}.`);
    } catch (err) {
      setCheckpointNotice(err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  const handleDeleteCheckpoint = async (id: number) => {
    const token = await getIdToken();
    if (!token) return;
    try {
      const res = await fetch(`/api/checkpoints/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setCheckpoints((prev) => prev.filter((c) => c.id !== id));
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {(
            [
              ['labs', 'Guided Practical Labs'],
              ['docs', `Dynamic Docs (v${documentation.generatedAtStateVersion})`],
              ['notebook', 'Engineering Notebook'],
              ['checkpoints', 'Lab Checkpoints'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                activeTab === id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {activeTab === 'labs' && (
          <div className="flex items-center gap-3">
            {progressNotice && (
              <span className="text-xs text-emerald-600 dark:text-emerald-400">
                {progressNotice}
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleSyncProgress()}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {user ? 'Save Progress' : 'Sign In to Save Progress'}
            </button>
          </div>
        )}
      </div>

      {activeTab === 'labs' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {learning.scenarios.map((scenario) => {
            const doneCount = scenario.objectives.filter((o) => o.completed).length;
            const isSelected = learning.activeScenarioId === scenario.id;
            return (
              <div
                key={scenario.id}
                className={`rounded-xl border p-5 space-y-4 bg-white dark:bg-slate-900/60 ${
                  isSelected
                    ? 'border-cyan-500/70'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {scenario.domain} · {scenario.difficulty}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {scenario.title}
                    </h3>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-cyan-600 dark:text-cyan-400 shrink-0">
                    {doneCount}/{scenario.objectives.length} done
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {scenario.summary}
                </p>

                <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  {scenario.objectives.map((obj) => (
                    <div key={obj.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span
                          className={
                            obj.completed
                              ? 'font-medium text-emerald-600 dark:text-emerald-400'
                              : 'font-medium text-slate-800 dark:text-slate-200'
                          }
                        >
                          {obj.completed ? 'Completed' : 'Pending'} · {obj.title}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {obj.description} · CLI:{' '}
                        <code className="font-mono text-cyan-600 dark:text-cyan-300">
                          {obj.hintCommand}
                        </code>
                      </div>
                    </div>
                  ))}
                </div>

                {!isSelected && (
                  <button
                    type="button"
                    onClick={() =>
                      void onDispatchCommand('LEARNING_SELECT_SCENARIO', {
                        scenarioId: scenario.id,
                      })
                    }
                    className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Focus Scenario
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {activeTab === 'docs' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Auto-Generated Architecture Diagram (Mermaid)
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                stateVersion {documentation.generatedAtStateVersion} · seq{' '}
                {documentation.generatedAtSequence}
              </span>
            </div>
            <pre className="p-3.5 rounded-lg bg-slate-950 text-cyan-200 text-xs font-mono overflow-x-auto">
              {documentation.architectureMermaid}
            </pre>
          </div>

          <div className="grid grid-cols-1 gap-6">
            {documentation.sections.map((section) => (
              <div
                key={section.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-3"
              >
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {section.title}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{section.summary}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Resource</th>
                        <th className="py-2 pr-4 font-medium">Provider / Scope</th>
                        <th className="py-2 pr-4 font-medium">Status</th>
                        <th className="py-2 font-medium">Live Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                      {section.rows.map((row, idx) => (
                        <tr key={`${section.id}-${idx}`}>
                          <td className="py-2 pr-4 text-slate-900 dark:text-slate-100">
                            {row.resource}
                          </td>
                          <td className="py-2 pr-4 text-slate-600 dark:text-slate-400">
                            {row.provider}
                          </td>
                          <td className="py-2 pr-4">{row.status}</td>
                          <td className="py-2 text-slate-600 dark:text-slate-400">{row.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'notebook' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Lab Notes (Local-First)
              </h3>
              <button
                type="button"
                onClick={handleCreateNote}
                className="px-3 py-1 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 whitespace-nowrap"
              >
                New Note
              </button>
            </div>
            <div className="space-y-2">
              {notes.map((n) => (
                <div
                  key={n.id}
                  className={`p-3 rounded-lg border cursor-pointer flex items-start justify-between gap-2 ${
                    activeNote?.id === n.id
                      ? 'border-cyan-500 bg-cyan-500/10'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                  onClick={() => setSelectedNoteId(n.id)}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate text-slate-900 dark:text-slate-100">
                      {n.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      v{n.stateVersion} · {n.synced ? 'Cloud synced' : 'Local only'}
                    </div>
                  </div>
                  {notes.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteNote(n.id);
                      }}
                      className="text-xs text-slate-400 hover:text-rose-500 px-1"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
            {activeNote ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <input
                    type="text"
                    value={activeNote.title}
                    onChange={(e) => updateActiveNote({ title: e.target.value })}
                    className="flex-1 min-w-[200px] px-3 py-2 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSyncNoteToCloud()}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-cyan-600 text-white whitespace-nowrap"
                  >
                    {user ? 'Sync Note to Cloud' : 'Sign In to Cloud Sync'}
                  </button>
                </div>

                {noteStatus && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">{noteStatus}</p>
                )}

                <textarea
                  value={activeNote.markdown}
                  onChange={(e) => updateActiveNote({ markdown: e.target.value })}
                  rows={12}
                  className="w-full p-3.5 text-xs font-mono leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </>
            ) : null}
          </div>
        </div>
      )}

      {activeTab === 'checkpoints' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Saved Simulation Checkpoints
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Capture the complete authoritative lab state and restore it deterministically later.
              </p>
            </div>
            {!user && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 whitespace-nowrap"
              >
                Sign In with Google
              </button>
            )}
          </div>

          {user && (
            <>
              <form onSubmit={handleSaveCheckpoint} className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={checkpointTitle}
                  onChange={(e) => setCheckpointTitle(e.target.value)}
                  placeholder="Checkpoint name (e.g., Pre-Chaos Mesh Baseline)"
                  className="flex-1 min-w-[240px] px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 whitespace-nowrap"
                >
                  Save Snapshot (v{snapshot.stateVersion})
                </button>
              </form>

              {checkpointNotice && (
                <p className="text-xs text-cyan-600 dark:text-cyan-400">{checkpointNotice}</p>
              )}

              {checkpoints.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No saved checkpoints yet. Capture your first simulation snapshot above.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
                  {checkpoints.map((cp) => (
                    <div
                      key={cp.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {cp.title}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          stateVersion {cp.stateVersion} · {cp.description}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleRestoreCheckpoint(cp.id)}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-cyan-600 text-white whitespace-nowrap"
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCheckpoint(cp.id)}
                          className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-rose-500 whitespace-nowrap"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

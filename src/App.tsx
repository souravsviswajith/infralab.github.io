import React, { useEffect, useState } from 'react';
import { Moon, Pause, Play, RotateCcw, StepForward, Sun } from 'lucide-react';
import { useAuth } from './context/AuthContext.tsx';
import { useSimulationSync } from './hooks/useSimulationSync.ts';
import { QuotaBanner } from './components/QuotaBanner.tsx';
import { Topology3DCanvas } from './components/Topology3DCanvas.tsx';
import { RegionsMapView } from './components/RegionsMapView.tsx';
import { EngineeringTerminal } from './components/EngineeringTerminal.tsx';
import { PipelineAndIaCPanel } from './components/PipelineAndIaCPanel.tsx';
import { ObservabilitySecurityPanel } from './components/ObservabilitySecurityPanel.tsx';
import { LearnerWorkspace } from './components/LearnerWorkspace.tsx';
import { AiAssistantPanel } from './components/AiAssistantPanel.tsx';
import { WorkspaceHubPanel } from './components/WorkspaceHubPanel.tsx';
import { GoogleSignInButton } from './components/GoogleSignInButton.tsx';

type ActiveSection = 'topology' | 'pipelines' | 'telemetry' | 'learning' | 'workspace' | 'assistant';

export default function App() {
  const { user, signInWithGoogle, signOut } = useAuth();
  const {
    snapshot,
    wsConnected,
    syncError,
    dispatchCommand,
    runTerminalCommand,
    refreshSnapshot,
  } = useSimulationSync();

  const [workspaceMode, setWorkspaceMode] = useState<'operations' | 'learner'>('operations');
  const [activeSection, setActiveSection] = useState<ActiveSection>('topology');
  const [topologyView, setTopologyView] = useState<'3d' | 'map'>('3d');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('edge-fw-paloalto');
  const [darkMode, setDarkMode] = useState(true);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  const navigateToSection = (section: ActiveSection) => {
    setActiveSection(section);
    if (section === 'learning') {
      setWorkspaceMode('learner');
    } else if (section === 'topology' || section === 'pipelines' || section === 'telemetry') {
      setWorkspaceMode('operations');
    }
  };

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600 dark:text-slate-400">
          {syncError ? `Reconnecting to simulation runtime (${syncError})...` : 'Loading InfraLab simulation state...'}
        </div>
      </div>
    );
  }

  const { infrastructure, devops, observability, cybersecurity } = snapshot.domains;
  const selectedNode =
    infrastructure.nodes.find((n) => n.id === selectedNodeId) ?? infrastructure.nodes[0];
  const openAlertsCount = observability.alerts.filter((a) => !a.acknowledged).length;
  const openIncidentsCount = cybersecurity.incidents.filter((i) => i.status !== 'resolved').length;
  const healthyNodesCount = infrastructure.nodes.filter((n) => n.health === 'healthy').length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100 flex flex-col">
      <QuotaBanner visible={quotaExceeded} />

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E131B]">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              navigateToSection('topology');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            InfraLab
          </a>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            {(
              [
                ['topology', 'Topology'],
                ['pipelines', 'Pipelines'],
                ['telemetry', 'Telemetry'],
                ['learning', 'Learning'],
                ['workspace', 'Workspace'],
                ['assistant', 'Assistant'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => navigateToSection(key)}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 dark:hover:text-white ${
                  activeSection === key
                    ? 'text-cyan-600 dark:text-cyan-400 underline underline-offset-8'
                    : ''
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Sign Out ({user.displayName?.split(' ')[0] || 'Account'})
              </button>
            ) : (
              <GoogleSignInButton onClick={() => void signInWithGoogle()} />
            )}
          </div>
        </div>
      </header>

      {/* Workspace Control Toolbar below header */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-[#0B0F14]">
        <div className="max-w-[1440px] mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200 dark:bg-slate-900 border border-slate-300 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceMode('operations');
                  if (activeSection === 'learning') setActiveSection('topology');
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  workspaceMode === 'operations'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Operations Console
              </button>
              <button
                type="button"
                onClick={() => {
                  setWorkspaceMode('learner');
                  setActiveSection('learning');
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  workspaceMode === 'learner'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Learning & Docs
              </button>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              Simulated Environment · v{snapshot.stateVersion} · tick {snapshot.clock.tickCount} ·{' '}
              {wsConnected ? 'Live Stream' : 'Polling'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void dispatchCommand(
                  snapshot.clock.status === 'running' ? 'SIM_PAUSE' : 'SIM_PLAY'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {snapshot.clock.status === 'running' ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Resume</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void dispatchCommand('SIM_STEP', { steps: 1 })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <StepForward className="w-3.5 h-3.5" />
              <span>Step +1</span>
            </button>

            <select
              aria-label="Simulation speed"
              value={snapshot.clock.speedMultiplier}
              onChange={(e) =>
                void dispatchCommand('SIM_SET_SPEED', {
                  speedMultiplier: Number(e.target.value),
                })
              }
              className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {[0.5, 1, 2, 5, 10].map((s) => (
                <option key={s} value={s}>
                  {s}x
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void dispatchCommand('SIM_RESET', { seed: 104729 })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              aria-label="Toggle color theme"
              onClick={() => setDarkMode((prev) => !prev)}
              className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 space-y-6">
        {/* Top Summary Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Simulated Nodes</div>
            <div className="text-xl font-semibold font-mono tabular-nums mt-1">
              {healthyNodesCount}/{infrastructure.nodes.length} Healthy
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Kubernetes Workloads</div>
            <div className="text-xl font-semibold font-mono tabular-nums mt-1">
              {infrastructure.workloads.reduce((acc, w) => acc + w.readyReplicas, 0)}/
              {infrastructure.workloads.reduce((acc, w) => acc + w.desiredReplicas, 0)} Ready
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Active Alerts</div>
            <div className="text-xl font-semibold font-mono tabular-nums mt-1">
              {openAlertsCount} Unacknowledged
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Security Incidents</div>
            <div className="text-xl font-semibold font-mono tabular-nums mt-1">
              {openIncidentsCount} Open
            </div>
          </div>
        </section>

        {/* Mobile section switcher */}
        <div className="flex md:hidden flex-wrap gap-2">
          {(
            [
              ['topology', 'Topology'],
              ['pipelines', 'Pipelines'],
              ['telemetry', 'Telemetry'],
              ['learning', 'Learning'],
              ['workspace', 'Workspace'],
              ['assistant', 'Assistant'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => navigateToSection(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                activeSection === key
                  ? 'bg-cyan-600 text-white'
                  : 'bg-slate-200 dark:bg-slate-900 text-slate-700 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Active View */}
        {activeSection === 'topology' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Primary Visual Stage (3D Topology or Google Maps Regions) */}
              <div className="lg:col-span-8 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setTopologyView('3d')}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                        topologyView === '3d'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      3D Cluster Topology
                    </button>
                    <button
                      type="button"
                      onClick={() => setTopologyView('map')}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                        topologyView === 'map'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Global Regions Map
                    </button>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    All telemetry and resources below operate strictly in simulation mode.
                  </span>
                </div>

                {topologyView === '3d' ? (
                  <Topology3DCanvas
                    nodes={infrastructure.nodes}
                    links={infrastructure.links}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={setSelectedNodeId}
                  />
                ) : (
                  <RegionsMapView
                    regions={infrastructure.regions}
                    onQuotaExceeded={() => setQuotaExceeded(true)}
                  />
                )}
              </div>

              {/* Node, Link & Workload Control Inspector */}
              <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-5">
                {selectedNode && (
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {selectedNode.provider.toUpperCase()} · {selectedNode.os.toUpperCase()} ·{' '}
                          {selectedNode.role}
                        </div>
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          {selectedNode.name}
                        </h3>
                      </div>
                      <span className="text-xs font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                        {selectedNode.health.toUpperCase()}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums py-2 border-y border-slate-200 dark:border-slate-800">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">CPU</div>
                        <div className="font-semibold">{selectedNode.cpuPct}%</div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">MEM</div>
                        <div className="font-semibold">{selectedNode.memoryPct}%</div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">IP</div>
                        <div className="font-semibold">{selectedNode.ipAddress}</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void dispatchCommand('INFRA_FAIL_NODE', {
                            nodeId: selectedNode.id,
                            mode: 'offline',
                          })
                        }
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 whitespace-nowrap"
                      >
                        Inject Fault
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void dispatchCommand('INFRA_RESTART_NODE', {
                            nodeId: selectedNode.id,
                          })
                        }
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 whitespace-nowrap"
                      >
                        Restart Node
                      </button>
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Kubernetes Workloads
                  </h4>
                  {infrastructure.workloads.map((wl) => (
                    <div
                      key={wl.id}
                      className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {wl.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {wl.readyReplicas}/{wl.desiredReplicas} ready · {wl.status}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void dispatchCommand('K8S_SCALE_WORKLOAD', {
                              name: wl.name,
                              replicas: Math.max(0, wl.desiredReplicas - 1),
                            })
                          }
                          className="w-7 h-7 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          -
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void dispatchCommand('K8S_SCALE_WORKLOAD', {
                              name: wl.name,
                              replicas: Math.min(12, wl.desiredReplicas + 1),
                            })
                          }
                          className="w-7 h-7 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Network Backbone Links
                  </h4>
                  {infrastructure.links.map((link) => (
                    <div
                      key={link.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-mono truncate text-slate-700 dark:text-slate-300">
                        {link.id} ({link.partitioned ? 'DOWN' : `${link.throughputMbps}Mbps`})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void dispatchCommand(
                            link.partitioned ? 'INFRA_HEAL_LINK' : 'INFRA_PARTITION_LINK',
                            { linkId: link.id }
                          )
                        }
                        className="px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        {link.partitioned ? 'Heal' : 'Partition'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <EngineeringTerminal
              nodes={infrastructure.nodes}
              onRunCommand={runTerminalCommand}
            />
          </div>
        )}

        {activeSection === 'pipelines' && (
          <PipelineAndIaCPanel devops={devops} onDispatchCommand={dispatchCommand} />
        )}

        {activeSection === 'telemetry' && (
          <ObservabilitySecurityPanel
            observability={observability}
            cybersecurity={cybersecurity}
            onDispatchCommand={dispatchCommand}
          />
        )}

        {activeSection === 'learning' && (
          <LearnerWorkspace
            snapshot={snapshot}
            onDispatchCommand={dispatchCommand}
            onRestoredSnapshot={refreshSnapshot}
          />
        )}

        {activeSection === 'workspace' && (
          <WorkspaceHubPanel
            snapshot={snapshot}
            onOpenNotebook={() => navigateToSection('learning')}
          />
        )}

        {activeSection === 'assistant' && <AiAssistantPanel />}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-4 px-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>InfraLab · Open-Source Infrastructure Engineering Simulation Platform (GNU GPL-3.0)</span>
          <span>Core learning runtime requires zero paid cloud provisioning</span>
        </div>
      </footer>
    </div>
  );
}

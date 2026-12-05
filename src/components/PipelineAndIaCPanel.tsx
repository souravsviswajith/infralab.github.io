import React, { useState } from 'react';
import type { DevOpsState } from '@infralab/domain-models';

interface PipelineAndIaCPanelProps {
  devops: DevOpsState;
  onDispatchCommand: (
    commandType: string,
    payload?: Record<string, unknown>
  ) => Promise<{ accepted: boolean; error?: string }>;
}

const STAGE_STYLE: Record<string, string> = {
  succeeded: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  running: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
  failed: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  skipped: 'border-slate-500/40 bg-slate-500/10 text-slate-500 dark:text-slate-400',
  queued: 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400',
  suspended: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
};

export const PipelineAndIaCPanel: React.FC<PipelineAndIaCPanelProps> = ({
  devops,
  onDispatchCommand,
}) => {
  const [selectedJobId, setSelectedJobId] = useState<string>('job-lint');
  const [busy, setBusy] = useState(false);

  const allJobs = devops.pipelines.flatMap((p) => p.jobs);
  const activeJob = allJobs.find((j) => j.id === selectedJobId) ?? allJobs[0];

  const handleTrigger = async (pipelineId: string) => {
    setBusy(true);
    try {
      await onDispatchCommand('DEVOPS_TRIGGER_PIPELINE', { pipelineId });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyTerraform = async () => {
    setBusy(true);
    try {
      await onDispatchCommand('DEVOPS_APPLY_TERRAFORM', {});
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* CI/CD DAG Workflows */}
      <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              CI/CD Execution Graphs
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Branch {devops.activeBranch} · Latest commit {devops.commits[0]?.sha ?? 'head'} ·{' '}
              {devops.cleanWorkingTree ? 'Working tree clean' : 'Uncommitted changes'}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTrigger('gha-deploy-prod')}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white whitespace-nowrap shrink-0"
          >
            Run Deploy Pipeline
          </button>
        </div>

        <div className="space-y-4">
          {devops.pipelines.map((pipeline) => (
            <div
              key={pipeline.id}
              className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/70 dark:bg-slate-950/50"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {pipeline.name}
                </span>
                <span className="font-mono text-slate-600 dark:text-slate-400">
                  {pipeline.provider} · {pipeline.status.toUpperCase()}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {pipeline.jobs.map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => setSelectedJobId(job.id)}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      STAGE_STYLE[job.status] ?? STAGE_STYLE.queued
                    } ${selectedJobId === job.id ? 'ring-2 ring-cyan-500/60' : ''}`}
                  >
                    <div className="text-xs font-semibold truncate">{job.name}</div>
                    <div className="text-[11px] font-mono tabular-nums mt-1">
                      {job.status.toUpperCase()} · {job.elapsedTicks}/{job.durationTicks}t
                    </div>
                    <div className="text-[11px] opacity-80 mt-0.5 truncate">
                      {job.needs.length ? `needs: ${job.needs.join(', ')}` : 'root stage'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {activeJob && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-200 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-semibold text-slate-200">
                Stage Logs · {activeJob.name}
              </span>
              <span className="font-mono">{activeJob.status.toUpperCase()}</span>
            </div>
            <pre className="text-xs font-mono leading-relaxed overflow-x-auto max-h-36">
              {activeJob.logs.join('\n')}
            </pre>
          </div>
        )}
      </div>

      {/* Terraform Plan JSON */}
      <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Infrastructure as Code Plan
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              {devops.terraformPlan.planId} · {devops.terraformPlan.workspace} ·{' '}
              {devops.terraformPlan.applied ? 'APPLIED' : 'PENDING'}
            </p>
          </div>
          <button
            type="button"
            disabled={busy || devops.terraformPlan.applied}
            onClick={() => void handleApplyTerraform()}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-cyan-600 text-white hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {devops.terraformPlan.applied ? 'Plan Applied' : 'Apply Terraform Plan'}
          </button>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
          {devops.terraformPlan.resourceChanges.map((change) => (
            <div key={change.address} className="py-3 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                  {change.address}
                </span>
                <span className="font-mono text-slate-600 dark:text-slate-400 shrink-0">
                  {change.action.toUpperCase()} · {change.provider.toUpperCase()}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">{change.summary}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

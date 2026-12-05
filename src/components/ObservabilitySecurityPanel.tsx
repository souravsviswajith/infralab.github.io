import React, { useState } from 'react';
import type { CybersecurityState, ObservabilityState } from '@infralab/domain-models';

interface ObservabilitySecurityPanelProps {
  observability: ObservabilityState;
  cybersecurity: CybersecurityState;
  onDispatchCommand: (
    commandType: string,
    payload?: Record<string, unknown>
  ) => Promise<{ accepted: boolean; error?: string }>;
}

export const ObservabilitySecurityPanel: React.FC<ObservabilitySecurityPanelProps> = ({
  observability,
  cybersecurity,
  onDispatchCommand,
}) => {
  const [subTab, setSubTab] = useState<'observability' | 'cybersecurity'>('observability');
  const [cidr, setCidr] = useState('203.0.113.0/24');
  const [port, setPort] = useState('443');
  const [vendor, setVendor] = useState<'paloalto' | 'cisco' | 'aws-sg'>('paloalto');

  const latestMetric = observability.metrics[observability.metrics.length - 1];
  const unackedCount = observability.alerts.filter((a) => !a.acknowledged).length;
  const openIncidents = cybersecurity.incidents.filter((i) => i.status !== 'resolved');

  const handleAddDenyRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cidr.trim()) return;
    await onDispatchCommand('SEC_ADD_FIREWALL_RULE', {
      sourceCidr: cidr.trim(),
      destinationPort: port.trim() || '443',
      action: 'DENY',
      vendor,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('observability')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              subTab === 'observability'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Observability & Alerts ({unackedCount})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('cybersecurity')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              subTab === 'cybersecurity'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Firewall & SIEM ({openIncidents.length} open)
          </button>
        </div>

        <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
          Mesh Throughput: {latestMetric?.value ?? 0} {latestMetric?.unit ?? 'Mbps'}
        </div>
      </div>

      {subTab === 'observability' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Active Alerts & Distributed Traces */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Active Alerts
              </h3>
              <button
                type="button"
                onClick={() => void onDispatchCommand('OBS_ACK_ALERT', { alertId: 'all' })}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Acknowledge All
              </button>
            </div>

            {observability.alerts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">No active alerts.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {observability.alerts.slice(0, 6).map((alert) => (
                  <div key={alert.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {alert.severity.toUpperCase()} · {alert.title}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400">
                        {alert.rootCauseHint}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={alert.acknowledged}
                      onClick={() =>
                        void onDispatchCommand('OBS_ACK_ALERT', { alertId: alert.id })
                      }
                      className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      {alert.acknowledged ? 'Acked' : 'Ack'}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Recent OpenTelemetry Traces
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-1.5 pr-3 font-medium">Trace</th>
                      <th className="py-1.5 pr-3 font-medium">Operation</th>
                      <th className="py-1.5 pr-3 font-medium text-right">Duration</th>
                      <th className="py-1.5 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 font-mono tabular-nums">
                    {observability.traces.slice(0, 6).map((tr) => (
                      <tr key={tr.spanId}>
                        <td className="py-1.5 pr-3 text-slate-600 dark:text-slate-400">{tr.traceId}</td>
                        <td className="py-1.5 pr-3 text-slate-900 dark:text-slate-200 font-sans truncate max-w-[180px]">
                          {tr.operationName}
                        </td>
                        <td className="py-1.5 pr-3 text-right">{tr.durationMs}ms</td>
                        <td
                          className={`py-1.5 text-right ${
                            tr.status === 'ERROR' ? 'text-rose-500' : 'text-emerald-500'
                          }`}
                        >
                          {tr.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Structured OTel Logs */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Synchronized OTel Log Stream
            </h3>
            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {observability.logs.slice(0, 12).map((log) => (
                <div
                  key={log.id}
                  className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      {log.severity} · {log.serviceName}
                    </span>
                    <span>
                      t+{log.simulationTimeMs}ms · {log.traceId}
                    </span>
                  </div>
                  <div className="text-slate-800 dark:text-slate-200">{log.body}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Firewall Rules + Red Team Probe */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Multi-Vendor Firewall Rules
              </h3>
              <button
                type="button"
                onClick={() =>
                  void onDispatchCommand('SEC_SIMULATE_ATTACK', {
                    sourceIp: '203.0.113.99',
                    targetNodeId: 'edge-fw-paloalto',
                  })
                }
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-amber-600 hover:bg-amber-500 text-white whitespace-nowrap"
              >
                Run Red Team Probe (Simulated)
              </button>
            </div>

            <form onSubmit={handleAddDenyRule} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <select
                value={vendor}
                onChange={(e) => setVendor(e.target.value as 'paloalto' | 'cisco' | 'aws-sg')}
                className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              >
                <option value="paloalto">Palo Alto</option>
                <option value="cisco">Cisco ACL</option>
                <option value="aws-sg">AWS SG</option>
              </select>
              <input
                type="text"
                value={cidr}
                onChange={(e) => setCidr(e.target.value)}
                placeholder="Source CIDR"
                className="px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <input
                type="text"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="Port"
                className="px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
              />
              <button
                type="submit"
                className="px-3 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-cyan-600 text-white whitespace-nowrap"
              >
                Block CIDR
              </button>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Vendor</th>
                    <th className="py-2 pr-3 font-medium">Source CIDR</th>
                    <th className="py-2 pr-3 font-medium">Port</th>
                    <th className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                  {cybersecurity.firewallRules.map((rule) => (
                    <tr key={rule.id}>
                      <td className="py-2 pr-3">{rule.vendor}</td>
                      <td className="py-2 pr-3">{rule.sourceCidr}</td>
                      <td className="py-2 pr-3">
                        {rule.protocol}/{rule.destinationPort}
                      </td>
                      <td
                        className={`py-2 text-right font-semibold ${
                          rule.action === 'DENY' ? 'text-rose-500' : 'text-emerald-500'
                        }`}
                      >
                        {rule.action}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* SIEM Incidents & Telemetry */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              SIEM Detection & Incident Response
            </h3>

            <div className="space-y-3">
              {cybersecurity.incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {inc.id.toUpperCase()} · {inc.title}
                    </span>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      {inc.severity.toUpperCase()} · {inc.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {inc.notes[inc.notes.length - 1]}
                  </p>
                  {inc.status !== 'resolved' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void onDispatchCommand('SEC_UPDATE_INCIDENT', {
                            incidentId: inc.id,
                            status: 'contained',
                          })
                        }
                        className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Contain
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onDispatchCommand('SEC_UPDATE_INCIDENT', {
                            incidentId: inc.id,
                            status: 'resolved',
                            note: 'Verified block & resolved via SIEM console.',
                          })
                        }
                        className="px-2.5 py-1 text-xs rounded bg-emerald-600 text-white hover:bg-emerald-500 whitespace-nowrap"
                      >
                        Mark Resolved
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Recent Security Telemetry
              </div>
              {cybersecurity.securityTelemetry.slice(0, 4).map((ev) => (
                <div
                  key={ev.id}
                  className="text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between gap-2"
                >
                  <span className="truncate">{ev.detail}</span>
                  <span className="font-mono shrink-0">
                    {ev.blocked ? 'BLOCKED' : 'ALLOWED'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

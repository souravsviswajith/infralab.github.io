import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SimulationEngine,
  createInitialSimulationState,
  replayEvents,
} from '@infralab/simulation-core';
import { executeSimulatedTerminalCommand } from '@infralab/command-runtime';
import type { SimulationCommand } from '@infralab/event-contracts';

afterEach(() => {
  vi.useRealTimers();
});

describe('Authoritative Simulation Engine & Command Runtime', () => {
  it('replays deterministic commands identically from the same initial seed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    const initialA = createInitialSimulationState(424242);
    const initialB = createInitialSimulationState(424242);

    const commands: SimulationCommand[] = [
      {
        commandId: 'cmd-1',
        correlationId: 'corr-1',
        actor: { uid: 'test-user', surface: 'operations-ui' },
        commandType: 'K8S_SCALE_WORKLOAD',
        payload: { name: 'api-gateway', replicas: 3 },
      },
      {
        commandId: 'cmd-2',
        correlationId: 'corr-2',
        actor: { uid: 'test-user', surface: 'operations-ui' },
        commandType: 'SIM_STEP',
        payload: { steps: 3 },
      },
      {
        commandId: 'cmd-3',
        correlationId: 'corr-3',
        actor: { uid: 'test-user', surface: 'operations-ui' },
        commandType: 'DEVOPS_TRIGGER_PIPELINE',
        payload: { pipelineId: 'gha-deploy-prod' },
      },
      {
        commandId: 'cmd-4',
        correlationId: 'corr-4',
        actor: { uid: 'test-user', surface: 'operations-ui' },
        commandType: 'SIM_STEP',
        payload: { steps: 6 },
      },
    ];

    const engineA = new SimulationEngine(initialA);
    for (const cmd of commands) {
      const res = engineA.dispatch(cmd);
      expect(res.accepted).toBe(true);
    }

    const replayed = replayEvents(initialB, commands);
    expect(replayed).toEqual(engineA.getSnapshot());
  });

  it('enforces command idempotency and optimistic stateVersion concurrency', () => {
    const engine = new SimulationEngine(createInitialSimulationState(104729));
    const cmd: SimulationCommand = {
      commandId: 'idem-cmd-1',
      correlationId: 'corr-idem',
      actor: { uid: 'u1', surface: 'operations-ui' },
      expectedStateVersion: 1,
      commandType: 'SIM_PAUSE',
      payload: {},
    };

    const first = engine.dispatch(cmd);
    expect(first.accepted).toBe(true);
    expect(first.duplicate).toBeUndefined();
    expect(first.snapshot.clock.status).toBe('paused');
    expect(first.snapshot.stateVersion).toBe(2);

    const duplicate = engine.dispatch(cmd);
    expect(duplicate.accepted).toBe(true);
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.events).toHaveLength(0);
    expect(duplicate.snapshot.stateVersion).toBe(2);

    const stale = engine.dispatch({
      commandId: 'stale-cmd-2',
      correlationId: 'corr-stale',
      actor: { uid: 'u1', surface: 'operations-ui' },
      expectedStateVersion: 1,
      commandType: 'SIM_PLAY',
      payload: {},
    });
    expect(stale.accepted).toBe(false);
    expect(stale.error).toContain('State version conflict');
    expect(stale.snapshot.clock.status).toBe('paused');
  });

  it('scales Kubernetes workloads and reconciles readyReplicas over ticks while updating learning & docs', () => {
    const engine = new SimulationEngine(createInitialSimulationState(104729));

    const scaleRes = engine.dispatch({
      commandId: 'k8s-scale-1',
      correlationId: 'corr-k8s',
      actor: { uid: 'learner-1', surface: 'terminal' },
      commandType: 'K8S_SCALE_WORKLOAD',
      payload: { name: 'api-gateway', replicas: 3 },
    });
    expect(scaleRes.accepted).toBe(true);

    let apiGw = engine.getSnapshot().domains.infrastructure.workloads.find((w) => w.name === 'api-gateway');
    expect(apiGw?.desiredReplicas).toBe(3);
    expect(apiGw?.readyReplicas).toBe(2);

    engine.dispatch({
      commandId: 'k8s-reconcile-1',
      correlationId: 'corr-k8s',
      actor: { uid: 'learner-1', surface: 'terminal' },
      commandType: 'K8S_RECONCILE',
      payload: {},
    });

    const snap = engine.getSnapshot();
    apiGw = snap.domains.infrastructure.workloads.find((w) => w.name === 'api-gateway');
    expect(apiGw?.readyReplicas).toBe(3);
    expect(apiGw?.status).toBe('Running');

    const k8sLab = snap.domains.learning.scenarios.find((s) => s.id === 'lab-k8s-resilience');
    expect(k8sLab?.objectives.every((o) => o.completed)).toBe(true);
    expect(snap.domains.documentation.generatedAtStateVersion).toBe(snap.stateVersion);
  });

  it('progresses DevOps GitHub Actions DAG respecting needs dependencies and Terraform apply', () => {
    const engine = new SimulationEngine(createInitialSimulationState(104729));

    engine.dispatch({
      commandId: 'tf-apply-1',
      correlationId: 'corr-devops',
      actor: { uid: 'ops-1', surface: 'operations-ui' },
      commandType: 'DEVOPS_APPLY_TERRAFORM',
      payload: {},
    });

    engine.dispatch({
      commandId: 'pipe-start-1',
      correlationId: 'corr-devops',
      actor: { uid: 'ops-1', surface: 'operations-ui' },
      commandType: 'DEVOPS_TRIGGER_PIPELINE',
      payload: { pipelineId: 'gha-deploy-prod' },
    });

    // Total job durations: 2 + 2 + 3 = 7 ticks (+ intermediate scheduling boundary)
    engine.dispatch({
      commandId: 'pipe-step-1',
      correlationId: 'corr-devops',
      actor: { uid: 'ops-1', surface: 'operations-ui' },
      commandType: 'SIM_STEP',
      payload: { steps: 10 },
    });

    const snap = engine.getSnapshot();
    const gha = snap.domains.devops.pipelines.find((p) => p.id === 'gha-deploy-prod');
    expect(gha?.status).toBe('succeeded');
    expect(gha?.jobs.every((j) => j.status === 'succeeded')).toBe(true);

    const devopsLab = snap.domains.learning.scenarios.find((s) => s.id === 'lab-devops-gitops');
    expect(devopsLab?.objectives.every((o) => o.completed)).toBe(true);
  });

  it('correlates SIEM incidents on unblocked simulated probes and blocks after firewall DENY rule', () => {
    const engine = new SimulationEngine(createInitialSimulationState(104729));

    // Probe before firewall DENY rule should trigger an incident
    engine.dispatch({
      commandId: 'sec-probe-open',
      correlationId: 'corr-sec',
      actor: { uid: 'redteam-1', surface: 'operations-ui' },
      commandType: 'SEC_SIMULATE_ATTACK',
      payload: { sourceIp: '203.0.113.88', targetNodeId: 'edge-fw-paloalto' },
    });

    let snap = engine.getSnapshot();
    expect(snap.domains.cybersecurity.securityTelemetry[0]?.blocked).toBe(false);
    expect(snap.domains.cybersecurity.incidents.length).toBeGreaterThanOrEqual(2);

    // Add Palo Alto DENY rule
    engine.dispatch({
      commandId: 'sec-fw-deny',
      correlationId: 'corr-sec',
      actor: { uid: 'blueteam-1', surface: 'operations-ui' },
      commandType: 'SEC_ADD_FIREWALL_RULE',
      payload: { sourceCidr: '203.0.113.0/24', destinationPort: '443', action: 'DENY', vendor: 'paloalto' },
    });

    // Probe after DENY rule should be blocked and not open a new incident
    const incCountBefore = engine.getSnapshot().domains.cybersecurity.incidents.length;
    engine.dispatch({
      commandId: 'sec-probe-blocked',
      correlationId: 'corr-sec',
      actor: { uid: 'redteam-1', surface: 'operations-ui' },
      commandType: 'SEC_SIMULATE_ATTACK',
      payload: { sourceIp: '203.0.113.99', targetNodeId: 'edge-fw-paloalto' },
    });

    snap = engine.getSnapshot();
    expect(snap.domains.cybersecurity.securityTelemetry[0]?.blocked).toBe(true);
    expect(snap.domains.cybersecurity.incidents.length).toBe(incCountBefore);

    // Resolve all incidents
    for (const inc of snap.domains.cybersecurity.incidents) {
      engine.dispatch({
        commandId: `resolve-${inc.id}`,
        correlationId: 'corr-sec',
        actor: { uid: 'blueteam-1', surface: 'operations-ui' },
        commandType: 'SEC_UPDATE_INCIDENT',
        payload: { incidentId: inc.id, status: 'resolved', note: 'Containment verified.' },
      });
    }

    const finalSnap = engine.getSnapshot();
    const secLab = finalSnap.domains.learning.scenarios.find((s) => s.id === 'lab-siem-purple');
    expect(secLab?.objectives.every((o) => o.completed)).toBe(true);
  });

  it('executes simulated terminal CLI tools and updates authoritative state', () => {
    const engine = new SimulationEngine(createInitialSimulationState(104729));

    const nodesRes = executeSimulatedTerminalCommand(engine, {
      command: 'kubectl get nodes',
      shellContext: 'linux',
    });
    expect(nodesRes.result.exitCode).toBe(0);
    expect(nodesRes.result.stdout.join('\n')).toContain('edge-fw-pa01');

    const dockerRes = executeSimulatedTerminalCommand(engine, {
      command: 'docker ps',
      shellContext: 'linux',
    });
    expect(dockerRes.result.exitCode).toBe(0);
    expect(dockerRes.result.stdout.join('\n')).toContain('envoy-ingress');

    const tfShowRes = executeSimulatedTerminalCommand(engine, {
      command: 'terraform show -json',
      shellContext: 'linux',
    });
    expect(tfShowRes.result.exitCode).toBe(0);
    expect(() => JSON.parse(tfShowRes.result.stdout.join('\n'))).not.toThrow();

    const scaleRes = executeSimulatedTerminalCommand(engine, {
      command: 'kubectl scale deployment/api-gateway --replicas=4',
      shellContext: 'linux',
    });
    expect(scaleRes.result.exitCode).toBe(0);
    expect(scaleRes.events.length).toBeGreaterThanOrEqual(2);

    const winSys = executeSimulatedTerminalCommand(engine, {
      command: 'systeminfo',
      shellContext: 'windows',
      activeNodeId: 'win-ad-db-01',
    });
    expect(winSys.result.exitCode).toBe(0);
    expect(winSys.result.shellPrompt).toContain('PS C:\\InfraLab\\win-sql-core01>');
    expect(winSys.result.stdout.join('\n')).toContain('Simulated Windows Server 2025 Datacenter');
  });
});

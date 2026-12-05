import type { AuthoritativeSimulationState, CloudProvider } from '@infralab/domain-models';
import type { SimulationCommand, SimulationEvent } from '@infralab/event-contracts';
import {
  buildDynamicDocumentation,
  createInitialSimulationState,
  evaluateLearningScenarios,
} from './initialState.ts';

function cloneState<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function mulberry32(seed: number): { next: () => number; nextSeed: number } {
  let t = (seed + 0x6d2b79f5) | 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  const nextVal = ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  return { next: () => nextVal, nextSeed: (seed + 1) | 0 };
}

export interface CommandDispatchResult {
  accepted: boolean;
  duplicate?: boolean;
  error?: string;
  events: SimulationEvent[];
  snapshot: AuthoritativeSimulationState;
}

export class SimulationEngine {
  private state: AuthoritativeSimulationState;
  private eventJournal: SimulationEvent[] = [];
  private processedCommandIds = new Set<string>();
  private listeners = new Set<(event: SimulationEvent, state: AuthoritativeSimulationState) => void>();

  constructor(initialState?: AuthoritativeSimulationState) {
    this.state = initialState ? cloneState(initialState) : createInitialSimulationState();
  }

  subscribe(listener: (event: SimulationEvent, state: AuthoritativeSimulationState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): AuthoritativeSimulationState {
    return cloneState(this.state);
  }

  getEvents(afterSequence = 0): SimulationEvent[] {
    return this.eventJournal.filter((e) => e.sequenceNumber > afterSequence).map(cloneState);
  }

  restoreSnapshot(snapshot: AuthoritativeSimulationState, events: SimulationEvent[] = []): void {
    this.state = cloneState(snapshot);
    this.eventJournal = events.map(cloneState);
    this.processedCommandIds.clear();
  }

  private nextDeterministicFloat(): number {
    const rng = mulberry32(this.state.clock.seed);
    this.state.clock.seed = rng.nextSeed;
    return rng.next();
  }

  private emitEvent(
    eventType: string,
    payload: Record<string, unknown>,
    correlationId: string,
    causationId: string
  ): SimulationEvent {
    this.state.lastSequenceNumber += 1;
    this.state.stateVersion += 1;

    const event: SimulationEvent = {
      sequenceNumber: this.state.lastSequenceNumber,
      stateVersion: this.state.stateVersion,
      eventId: `evt-${this.state.lastSequenceNumber}-${this.state.clock.tickCount}`,
      correlationId,
      causationId,
      schemaVersion: '1.0.0',
      timestamp: new Date().toISOString(),
      simulationTimeMs: this.state.clock.simulationTimeMs,
      eventType,
      payload: cloneState(payload),
    };

    this.eventJournal.push(event);
    if (this.eventJournal.length > 1000) {
      this.eventJournal.shift();
    }
    return event;
  }

  private refreshDerivedLayers(): void {
    this.state.domains.documentation = buildDynamicDocumentation(this.state);
    this.state.domains.learning.scenarios = evaluateLearningScenarios(this.state);
  }

  private advanceSingleTick(correlationId: string, causationId: string): SimulationEvent[] {
    const emitted: SimulationEvent[] = [];
    this.state.clock.tickCount += 1;
    this.state.clock.simulationTimeMs += 1000;

    const { infrastructure, devops, observability, cybersecurity } = this.state.domains;

    // 1. Update node & link telemetry deterministically
    let totalThroughput = 0;
    for (const node of infrastructure.nodes) {
      if (node.health === 'offline') {
        node.cpuPct = 0;
        node.memoryPct = 0;
      } else {
        const delta = Math.round((this.nextDeterministicFloat() - 0.5) * 6);
        const basePenalty = node.health === 'degraded' ? 22 : node.health === 'critical' ? 35 : 0;
        node.cpuPct = Math.max(8, Math.min(98, node.cpuPct + delta + (basePenalty > 0 ? 2 : 0)));
        node.memoryPct = Math.max(18, Math.min(96, node.memoryPct + Math.round(delta / 2)));
      }
    }

    for (const link of infrastructure.links) {
      const src = infrastructure.nodes.find((n) => n.id === link.sourceId);
      const dst = infrastructure.nodes.find((n) => n.id === link.targetId);
      if (link.partitioned || src?.health === 'offline' || dst?.health === 'offline') {
        link.throughputMbps = 0;
        link.packetLossPct = 100;
      } else {
        const jitter = Math.round((this.nextDeterministicFloat() - 0.5) * 180);
        link.throughputMbps = Math.max(120, Math.min(link.bandwidthMbps, link.throughputMbps + jitter));
        link.packetLossPct = src?.health === 'degraded' || dst?.health === 'degraded' ? 4 : 0;
      }
      totalThroughput += link.throughputMbps;
    }

    // Update region health from hosted nodes
    for (const region of infrastructure.regions) {
      const hosted = infrastructure.nodes.filter((n) => n.regionId === region.id);
      if (hosted.some((n) => n.health === 'offline' || n.health === 'critical')) {
        region.health = 'critical';
      } else if (hosted.some((n) => n.health === 'degraded')) {
        region.health = 'degraded';
      } else {
        region.health = 'healthy';
      }
    }

    // 2. Kubernetes desired-state reconciliation loop
    for (const wl of infrastructure.workloads) {
      const hostNode = infrastructure.nodes.find((n) => n.id === wl.nodeId);
      const partitioned = infrastructure.links.some(
        (l) => l.partitioned && (l.sourceId === wl.nodeId || l.targetId === wl.nodeId)
      );
      if (!hostNode || hostNode.health === 'offline') {
        wl.readyReplicas = 0;
        wl.status = 'Pending';
      } else if (partitioned || hostNode.health === 'critical') {
        wl.readyReplicas = Math.max(0, Math.min(wl.desiredReplicas, 1));
        wl.status = 'Degraded';
      } else if (wl.readyReplicas < wl.desiredReplicas) {
        wl.readyReplicas += 1;
        wl.status = wl.readyReplicas === wl.desiredReplicas ? 'Running' : 'Pending';
      } else if (wl.readyReplicas > wl.desiredReplicas) {
        wl.readyReplicas = wl.desiredReplicas;
        wl.status = 'Running';
      } else {
        wl.status = 'Running';
      }
    }

    // 3. Advance active DevOps pipelines respecting `needs` DAG & failure skips
    for (const pipeline of devops.pipelines) {
      if (pipeline.status !== 'running') continue;
      let anyRunning = false;
      let anyFailed = false;

      for (const job of pipeline.jobs) {
        if (job.status === 'failed') anyFailed = true;
        if (job.status === 'running') {
          job.elapsedTicks += 1;
          job.logs.push(
            `[t+${this.state.clock.simulationTimeMs}ms] ${job.name}: step ${job.elapsedTicks}/${job.durationTicks}`
          );
          if (job.elapsedTicks >= job.durationTicks) {
            job.status = 'succeeded';
            job.logs.push(`[t+${this.state.clock.simulationTimeMs}ms] ${job.name} completed successfully.`);
          } else {
            anyRunning = true;
          }
        } else if (job.status === 'queued') {
          const deps = job.needs.map((id) => pipeline.jobs.find((j) => j.id === id));
          const depsFailed = deps.some((d) => d?.status === 'failed' || d?.status === 'skipped');
          const depsDone = deps.every((d) => d?.status === 'succeeded');
          if (depsFailed && job.condition !== 'always') {
            job.status = 'skipped';
            job.logs.push(`Skipped due to upstream dependency failure.`);
          } else if (depsDone) {
            job.status = 'running';
            job.elapsedTicks = 0;
            job.logs = [`[${pipeline.provider}] Started ${job.name}`];
            anyRunning = true;
          }
        }
      }

      if (!anyRunning && pipeline.jobs.every((j) => ['succeeded', 'failed', 'skipped'].includes(j.status))) {
        pipeline.status = anyFailed ? 'failed' : 'succeeded';
      }
    }

    // 4. Emit OTel metric & trace sample
    observability.metrics.push({
      name: 'infralab.mesh.throughput_mbps',
      unit: 'Mbps',
      value: totalThroughput,
      resourceId: 'core-rtr-cisco',
      simulationTimeMs: this.state.clock.simulationTimeMs,
    });
    if (observability.metrics.length > 60) {
      observability.metrics.shift();
    }

    const dbLinkDown = infrastructure.links.some((l) => l.id === 'link-cp-db' && l.partitioned);
    const traceId = `tr-${String(this.state.clock.tickCount).padStart(4, '0')}`;
    observability.traces.unshift({
      traceId,
      spanId: `sp-${this.state.clock.tickCount}`,
      serviceName: 'api-gateway',
      operationName: dbLinkDown ? 'HTTP GET /v1/orders (DB timeout)' : 'HTTP GET /v1/orders',
      durationMs: dbLinkDown ? 1420 : Math.round(11 + this.nextDeterministicFloat() * 14),
      status: dbLinkDown ? 'ERROR' : 'OK',
      simulationTimeMs: this.state.clock.simulationTimeMs,
    });
    if (observability.traces.length > 25) {
      observability.traces.pop();
    }

    // 5. Evaluate firewall hits for ongoing telemetry
    for (const container of infrastructure.containers) {
      if (container.state === 'running') container.uptimeSec += 1;
    }

    // Keep security telemetry bounded
    if (cybersecurity.securityTelemetry.length > 40) {
      cybersecurity.securityTelemetry = cybersecurity.securityTelemetry.slice(0, 40);
    }
    if (observability.logs.length > 60) {
      observability.logs = observability.logs.slice(0, 60);
    }

    emitted.push(
      this.emitEvent(
        'SIM_TICK_ADVANCED',
        { tickCount: this.state.clock.tickCount, simulationTimeMs: this.state.clock.simulationTimeMs },
        correlationId,
        causationId
      )
    );
    return emitted;
  }

  dispatch(command: SimulationCommand): CommandDispatchResult {
    if (this.processedCommandIds.has(command.commandId)) {
      return {
        accepted: true,
        duplicate: true,
        events: [],
        snapshot: this.getSnapshot(),
      };
    }

    if (
      command.expectedStateVersion !== undefined &&
      command.expectedStateVersion !== this.state.stateVersion
    ) {
      return {
        accepted: false,
        error: `State version conflict: expected ${command.expectedStateVersion}, current ${this.state.stateVersion}`,
        events: [],
        snapshot: this.getSnapshot(),
      };
    }

    this.processedCommandIds.add(command.commandId);
    const events: SimulationEvent[] = [];
    const p = command.payload ?? {};

    switch (command.commandType) {
      case 'SIM_PLAY': {
        this.state.clock.status = 'running';
        events.push(this.emitEvent('SIM_CLOCK_RESUMED', {}, command.correlationId, command.commandId));
        break;
      }
      case 'SIM_PAUSE': {
        this.state.clock.status = 'paused';
        events.push(this.emitEvent('SIM_CLOCK_PAUSED', {}, command.correlationId, command.commandId));
        break;
      }
      case 'SIM_SET_SPEED': {
        const speed = Number(p.speedMultiplier);
        if (![0.5, 1, 2, 5, 10].includes(speed)) {
          return { accepted: false, error: 'Unsupported speedMultiplier', events: [], snapshot: this.getSnapshot() };
        }
        this.state.clock.speedMultiplier = speed as 0.5 | 1 | 2 | 5 | 10;
        events.push(
          this.emitEvent('SIM_SPEED_CHANGED', { speedMultiplier: speed }, command.correlationId, command.commandId)
        );
        break;
      }
      case 'SIM_STEP': {
        const steps = Math.max(1, Math.min(20, Number(p.steps ?? 1)));
        for (let i = 0; i < steps; i++) {
          events.push(...this.advanceSingleTick(command.correlationId, command.commandId));
        }
        break;
      }
      case 'SIM_RESET': {
        const nextSeed = typeof p.seed === 'number' ? p.seed : 104729;
        this.state = createInitialSimulationState(nextSeed);
        this.eventJournal = [];
        this.processedCommandIds.clear();
        events.push(this.emitEvent('SIM_RESET', { seed: nextSeed }, command.correlationId, command.commandId));
        break;
      }
      case 'INFRA_FAIL_NODE': {
        const nodeId = String(p.nodeId ?? '');
        const node = this.state.domains.infrastructure.nodes.find((n) => n.id === nodeId || n.name === nodeId);
        if (!node) {
          return { accepted: false, error: `Node ${nodeId} not found`, events: [], snapshot: this.getSnapshot() };
        }
        node.health = p.mode === 'degraded' ? 'degraded' : 'offline';
        this.state.domains.observability.logs.unshift({
          id: `log-${Date.now()}-${this.state.lastSequenceNumber}`,
          simulationTimeMs: this.state.clock.simulationTimeMs,
          severity: 'ERROR',
          serviceName: node.name,
          traceId: `tr-${this.state.clock.tickCount}`,
          body: `Fault injected on ${node.name}: state transitioned to ${node.health}.`,
          attributes: { nodeId: node.id, provider: node.provider },
        });
        this.state.domains.observability.alerts.unshift({
          id: `alert-${node.id}-${this.state.clock.tickCount}`,
          severity: 'critical',
          title: `Node ${node.name} is ${node.health}`,
          sourceId: node.id,
          acknowledged: false,
          triggeredAtMs: this.state.clock.simulationTimeMs,
          rootCauseHint: `Inspect node ${node.name} or run infralab node restart ${node.id}.`,
        });
        events.push(
          this.emitEvent('INFRA_NODE_FAULTED', { nodeId: node.id, health: node.health }, command.correlationId, command.commandId)
        );
        break;
      }
      case 'INFRA_RESTART_NODE': {
        const nodeId = String(p.nodeId ?? '');
        const node = this.state.domains.infrastructure.nodes.find((n) => n.id === nodeId || n.name === nodeId);
        if (!node) {
          return { accepted: false, error: `Node ${nodeId} not found`, events: [], snapshot: this.getSnapshot() };
        }
        node.health = 'healthy';
        node.cpuPct = 28;
        node.memoryPct = 42;
        this.state.domains.observability.logs.unshift({
          id: `log-${Date.now()}-${this.state.lastSequenceNumber}`,
          simulationTimeMs: this.state.clock.simulationTimeMs,
          severity: 'INFO',
          serviceName: node.name,
          traceId: `tr-${this.state.clock.tickCount}`,
          body: `Node ${node.name} recovered to healthy state.`,
          attributes: { nodeId: node.id },
        });
        events.push(
          this.emitEvent('INFRA_NODE_RECOVERED', { nodeId: node.id }, command.correlationId, command.commandId)
        );
        break;
      }
      case 'INFRA_PARTITION_LINK':
      case 'INFRA_HEAL_LINK': {
        const linkId = String(p.linkId ?? '');
        const link = this.state.domains.infrastructure.links.find((l) => l.id === linkId);
        if (!link) {
          return { accepted: false, error: `Link ${linkId} not found`, events: [], snapshot: this.getSnapshot() };
        }
        const partition = command.commandType === 'INFRA_PARTITION_LINK';
        link.partitioned = partition;
        link.packetLossPct = partition ? 100 : 0;
        if (partition) {
          this.state.domains.observability.alerts.unshift({
            id: `alert-${link.id}-${this.state.clock.tickCount}`,
            severity: 'critical',
            title: `Network Partition on ${link.sourceId} <-> ${link.targetId}`,
            sourceId: link.id,
            acknowledged: false,
            triggeredAtMs: this.state.clock.simulationTimeMs,
            rootCauseHint: `Heal link ${link.id} to restore East-West routing.`,
          });
        }
        events.push(
          this.emitEvent(
            partition ? 'NET_LINK_PARTITIONED' : 'NET_LINK_HEALED',
            { linkId: link.id },
            command.correlationId,
            command.commandId
          )
        );
        break;
      }
      case 'K8S_SCALE_WORKLOAD': {
        const workloadName = String(p.name ?? '');
        const replicas = Math.max(0, Math.min(12, Number(p.replicas ?? 1)));
        const wl = this.state.domains.infrastructure.workloads.find(
          (w) => w.name === workloadName || w.id === workloadName
        );
        if (!wl) {
          return { accepted: false, error: `Workload ${workloadName} not found`, events: [], snapshot: this.getSnapshot() };
        }
        wl.desiredReplicas = replicas;
        wl.readyReplicas = Math.min(wl.readyReplicas, replicas);
        events.push(
          this.emitEvent(
            'K8S_WORKLOAD_SCALED',
            { workloadId: wl.id, name: wl.name, desiredReplicas: replicas },
            command.correlationId,
            command.commandId
          )
        );
        break;
      }
      case 'K8S_RECONCILE': {
        events.push(...this.advanceSingleTick(command.correlationId, command.commandId));
        break;
      }
      case 'DEVOPS_TRIGGER_PIPELINE': {
        const pipelineId = String(p.pipelineId ?? 'gha-deploy-prod');
        const pipeline = this.state.domains.devops.pipelines.find((pl) => pl.id === pipelineId);
        if (!pipeline) {
          return { accepted: false, error: `Pipeline ${pipelineId} not found`, events: [], snapshot: this.getSnapshot() };
        }
        pipeline.status = 'running';
        pipeline.jobs.forEach((job, idx) => {
          job.elapsedTicks = 0;
          job.status = idx === 0 && job.needs.length === 0 ? 'running' : 'queued';
          job.logs =
            job.status === 'running'
              ? [`[${pipeline.provider}] Started ${job.name}`]
              : [`Waiting on ${job.needs.join(', ') || 'scheduler'}`];
        });
        events.push(
          this.emitEvent('DEVOPS_PIPELINE_STARTED', { pipelineId: pipeline.id }, command.correlationId, command.commandId)
        );
        break;
      }
      case 'DEVOPS_APPLY_TERRAFORM': {
        const plan = this.state.domains.devops.terraformPlan;
        plan.applied = true;
        this.state.domains.observability.logs.unshift({
          id: `log-tf-${this.state.clock.tickCount}`,
          simulationTimeMs: this.state.clock.simulationTimeMs,
          severity: 'INFO',
          serviceName: 'terraform-engine',
          traceId: `tr-tf-${this.state.clock.tickCount}`,
          body: `Applied Terraform plan ${plan.planId} (${plan.resourceChanges.filter((c) => c.action !== 'no-op').length} mutated resources).`,
          attributes: { workspace: plan.workspace },
        });
        events.push(
          this.emitEvent('IAC_TERRAFORM_APPLIED', { planId: plan.planId }, command.correlationId, command.commandId)
        );
        break;
      }
      case 'SEC_ADD_FIREWALL_RULE': {
        const sourceCidr = String(p.sourceCidr ?? '203.0.113.0/24');
        const destinationPort = String(p.destinationPort ?? '443');
        const action = p.action === 'ALLOW' ? 'ALLOW' : 'DENY';
        const vendor = (['paloalto', 'cisco', 'aws-sg'].includes(String(p.vendor))
          ? String(p.vendor)
          : 'paloalto') as 'paloalto' | 'cisco' | 'aws-sg';
        const rule = {
          id: `fw-${this.state.domains.cybersecurity.firewallRules.length + 1}`,
          vendor,
          priority: 50,
          sourceCidr,
          destinationPort,
          protocol: 'TCP' as const,
          action: action as 'ALLOW' | 'DENY',
          hitCount: 0,
        };
        this.state.domains.cybersecurity.firewallRules.unshift(rule);
        events.push(
          this.emitEvent('SEC_FIREWALL_RULE_ADDED', { rule }, command.correlationId, command.commandId)
        );
        break;
      }
      case 'SEC_SIMULATE_ATTACK': {
        const sourceIp = String(p.sourceIp ?? '203.0.113.99');
        const targetNodeId = String(p.targetNodeId ?? 'edge-fw-paloalto');
        const blocked = this.state.domains.cybersecurity.firewallRules.some(
          (r) => r.action === 'DENY' && sourceIp.startsWith(r.sourceCidr.split('.').slice(0, 3).join('.'))
        );
        const secEvent = {
          id: `sec-ev-${Date.now()}-${this.state.lastSequenceNumber}`,
          simulationTimeMs: this.state.clock.simulationTimeMs,
          sourceIp,
          targetNodeId,
          category: 'port-scan' as const,
          severity: blocked ? ('low' as const) : ('high' as const),
          blocked,
          detail: blocked
            ? `Blocked simulated probe from ${sourceIp} against ${targetNodeId} via firewall policy.`
            : `Unblocked simulated probe from ${sourceIp} reached ${targetNodeId}!`,
        };
        this.state.domains.cybersecurity.securityTelemetry.unshift(secEvent);
        if (!blocked) {
          const scanRule = this.state.domains.cybersecurity.siemRules.find((r) => r.id === 'siem-rule-scan');
          if (scanRule) scanRule.matchCount += 1;
          this.state.domains.cybersecurity.incidents.unshift({
            id: `inc-${100 + this.state.domains.cybersecurity.incidents.length + 1}`,
            title: `Unblocked Simulated Intrusion Probe (${sourceIp})`,
            severity: 'high',
            status: 'open',
            targetNodeId,
            detectedByRuleId: 'siem-rule-scan',
            createdAtMs: this.state.clock.simulationTimeMs,
            notes: [`Triggered by Red Team simulation targeting ${targetNodeId}.`],
          });
        }
        events.push(
          this.emitEvent('SEC_TELEMETRY_RECORDED', { secEvent }, command.correlationId, command.commandId)
        );
        break;
      }
      case 'SEC_UPDATE_INCIDENT': {
        const incidentId = String(p.incidentId ?? '');
        const status = String(p.status ?? 'resolved') as 'open' | 'investigating' | 'contained' | 'resolved';
        const inc = this.state.domains.cybersecurity.incidents.find((i) => i.id === incidentId);
        if (!inc) {
          return { accepted: false, error: `Incident ${incidentId} not found`, events: [], snapshot: this.getSnapshot() };
        }
        inc.status = status;
        if (typeof p.note === 'string' && p.note.trim()) {
          inc.notes.push(p.note.trim());
        }
        events.push(
          this.emitEvent('SEC_INCIDENT_UPDATED', { incidentId: inc.id, status }, command.correlationId, command.commandId)
        );
        break;
      }
      case 'OBS_ACK_ALERT': {
        const alertId = String(p.alertId ?? 'all');
        for (const alert of this.state.domains.observability.alerts) {
          if (alertId === 'all' || alert.id === alertId) {
            alert.acknowledged = true;
          }
        }
        events.push(
          this.emitEvent('OBS_ALERT_ACKED', { alertId }, command.correlationId, command.commandId)
        );
        break;
      }
      case 'LEARNING_SELECT_SCENARIO': {
        const scenarioId = String(p.scenarioId ?? '');
        const found = this.state.domains.learning.scenarios.some((s) => s.id === scenarioId);
        if (!found) {
          return { accepted: false, error: `Scenario ${scenarioId} not found`, events: [], snapshot: this.getSnapshot() };
        }
        this.state.domains.learning.activeScenarioId = scenarioId;
        events.push(
          this.emitEvent('LEARNING_SCENARIO_SELECTED', { scenarioId }, command.correlationId, command.commandId)
        );
        break;
      }
      default:
        return { accepted: false, error: `Unsupported command ${command.commandType}`, events: [], snapshot: this.getSnapshot() };
    }

    this.refreshDerivedLayers();
    const snapshot = this.getSnapshot();
    for (const evt of events) {
      for (const listener of this.listeners) {
        listener(evt, snapshot);
      }
    }

    return {
      accepted: true,
      events,
      snapshot,
    };
  }
}

export function replayEvents(
  initialSnapshot: AuthoritativeSimulationState,
  commands: SimulationCommand[]
): AuthoritativeSimulationState {
  const replayEngine = new SimulationEngine(initialSnapshot);
  for (const cmd of commands) {
    replayEngine.dispatch(cmd);
  }
  return replayEngine.getSnapshot();
}

export type { CloudProvider };

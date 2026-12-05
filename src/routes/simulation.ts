import { Router } from 'express';
import { SimulationEngine } from '@infralab/simulation-core';
import {
  SimulationCommandSchema,
  TerminalExecutionRequestSchema,
} from '@infralab/simulation-contracts';
import { executeSimulatedTerminalCommand } from '@infralab/command-runtime';

export const simulationEngine = new SimulationEngine();

let tickTimer: NodeJS.Timeout | null = null;
let lastTickAt = Date.now();

export function startSimulationTickLoop(): void {
  if (tickTimer) return;
  tickTimer = setInterval(() => {
    const snap = simulationEngine.getSnapshot();
    if (snap.clock.status !== 'running') {
      lastTickAt = Date.now();
      return;
    }
    const intervalMs = Math.max(200, Math.round(1000 / snap.clock.speedMultiplier));
    const now = Date.now();
    if (now - lastTickAt >= intervalMs) {
      lastTickAt = now;
      simulationEngine.dispatch({
        commandId: `tick-${snap.clock.tickCount + 1}-${now}`,
        correlationId: `corr-tick-${snap.clock.tickCount + 1}`,
        actor: { uid: 'simulation-clock', surface: 'system' },
        commandType: 'SIM_STEP',
        payload: { steps: 1 },
      });
    }
  }, 150);
}

export function createSimulationRouter(): Router {
  const router = Router();

  router.get('/snapshot', (_req, res) => {
    res.json({ snapshot: simulationEngine.getSnapshot() });
  });

  router.get('/events', (req, res) => {
    const afterSequence = Math.max(0, Number(req.query.afterSequence ?? 0) || 0);
    const snap = simulationEngine.getSnapshot();
    res.json({
      events: simulationEngine.getEvents(afterSequence),
      lastSequenceNumber: snap.lastSequenceNumber,
      stateVersion: snap.stateVersion,
    });
  });

  router.post('/command', (req, res) => {
    const parsed = SimulationCommandSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        accepted: false,
        error: 'Invalid simulation command payload.',
        details: parsed.error.flatten(),
      });
      return;
    }

    const result = simulationEngine.dispatch(parsed.data);
    res.status(result.accepted ? 200 : 409).json(result);
  });

  router.post('/terminal', (req, res) => {
    const parsed = TerminalExecutionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid terminal execution payload.',
        details: parsed.error.flatten(),
      });
      return;
    }

    const execution = executeSimulatedTerminalCommand(simulationEngine, parsed.data);
    res.json({
      result: execution.result,
      events: execution.events,
      snapshot: simulationEngine.getSnapshot(),
    });
  });

  router.get('/unreal-contract', (_req, res) => {
    const snap = simulationEngine.getSnapshot();
    res.json({
      schemaVersion: snap.schemaVersion,
      clientRole: 'visualization-and-interaction-only',
      authoritativeSimulationOwner: 'infralab-simulation-core',
      stateVersion: snap.stateVersion,
      lastSequenceNumber: snap.lastSequenceNumber,
      executionMode: snap.executionMode,
      nodes: snap.domains.infrastructure.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        provider: n.provider,
        role: n.role,
        health: n.health,
        position3d: n.position3d,
        cpuPct: n.cpuPct,
      })),
      links: snap.domains.infrastructure.links.map((l) => ({
        id: l.id,
        sourceId: l.sourceId,
        targetId: l.targetId,
        partitioned: l.partitioned,
        throughputMbps: l.throughputMbps,
      })),
      activeAlertsCount: snap.domains.observability.alerts.filter((a) => !a.acknowledged).length,
      supportedCommandTypes: [
        'SIM_STEP',
        'INFRA_FAIL_NODE',
        'INFRA_RESTART_NODE',
        'INFRA_PARTITION_LINK',
        'INFRA_HEAL_LINK',
      ],
    });
  });

  return router;
}

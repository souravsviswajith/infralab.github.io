import { z } from 'zod';

export const CommandActorSchema = z.object({
  uid: z.string().min(1).max(128),
  surface: z.enum(['operations-ui', 'learner-ui', 'terminal', 'unreal', 'system']),
});

export const SimulationCommandSchema = z.object({
  commandId: z.string().min(1).max(128),
  correlationId: z.string().min(1).max(128),
  actor: CommandActorSchema,
  expectedStateVersion: z.number().int().nonnegative().optional(),
  commandType: z.enum([
    'SIM_PLAY',
    'SIM_PAUSE',
    'SIM_STEP',
    'SIM_SET_SPEED',
    'SIM_RESET',
    'INFRA_RESTART_NODE',
    'INFRA_FAIL_NODE',
    'INFRA_PARTITION_LINK',
    'INFRA_HEAL_LINK',
    'K8S_SCALE_WORKLOAD',
    'K8S_RECONCILE',
    'DEVOPS_TRIGGER_PIPELINE',
    'DEVOPS_APPLY_TERRAFORM',
    'SEC_ADD_FIREWALL_RULE',
    'SEC_SIMULATE_ATTACK',
    'SEC_UPDATE_INCIDENT',
    'OBS_ACK_ALERT',
    'LEARNING_SELECT_SCENARIO',
  ]),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export type ValidatedSimulationCommand = z.infer<typeof SimulationCommandSchema>;

export const TerminalExecutionRequestSchema = z.object({
  command: z.string().min(1).max(512),
  shellContext: z.enum(['linux', 'windows']).default('linux'),
  activeNodeId: z.string().min(1).max(128).optional(),
});

export type TerminalExecutionRequest = z.infer<typeof TerminalExecutionRequestSchema>;

export interface TerminalExecutionResult {
  exitCode: number;
  stdout: string[];
  stderr: string[];
  shellPrompt: string;
  emittedEventsCount: number;
  stateVersion: number;
}

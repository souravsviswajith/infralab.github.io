export type ActorSurface =
  | 'operations-ui'
  | 'learner-ui'
  | 'terminal'
  | 'unreal'
  | 'system';

export interface CommandActor {
  uid: string;
  surface: ActorSurface;
}

export interface SimulationCommand<TPayload = Record<string, unknown>> {
  commandId: string;
  correlationId: string;
  actor: CommandActor;
  expectedStateVersion?: number;
  commandType: string;
  payload: TPayload;
}

export interface SimulationEvent<TPayload = Record<string, unknown>> {
  sequenceNumber: number;
  stateVersion: number;
  eventId: string;
  correlationId: string;
  causationId: string;
  schemaVersion: '1.0.0';
  timestamp: string;
  simulationTimeMs: number;
  eventType: string;
  payload: TPayload;
}

export interface EventEnvelopeStreamMessage {
  type: 'event' | 'snapshot' | 'ack' | 'error';
  sequenceNumber?: number;
  stateVersion?: number;
  event?: SimulationEvent;
  error?: string;
}

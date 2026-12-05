export type CloudProvider =
  | 'aws'
  | 'gcp'
  | 'azure'
  | 'ibm'
  | 'cisco'
  | 'paloalto'
  | 'onprem';

export type ResourceHealth = 'healthy' | 'degraded' | 'critical' | 'offline';
export type OperatingSystemKind = 'linux' | 'windows';

export interface SimulatedRegion {
  id: string;
  name: string;
  provider: CloudProvider;
  code: string;
  lat: number;
  lng: number;
  health: ResourceHealth;
  latencyMs: number;
  packetLossPct: number;
  simulatedOnly: true;
}

export interface ComputeNode {
  id: string;
  name: string;
  provider: CloudProvider;
  regionId: string;
  vpcId: string;
  role: 'k8s-control' | 'k8s-worker' | 'firewall' | 'database' | 'bastion' | 'router';
  os: OperatingSystemKind;
  cpuPct: number;
  memoryPct: number;
  diskPct: number;
  health: ResourceHealth;
  ipAddress: string;
  position3d: [number, number, number];
}

export interface NetworkLink {
  id: string;
  sourceId: string;
  targetId: string;
  bandwidthMbps: number;
  throughputMbps: number;
  latencyMs: number;
  packetLossPct: number;
  partitioned: boolean;
  encrypted: boolean;
}

export interface K8sWorkload {
  id: string;
  name: string;
  namespace: string;
  nodeId: string;
  desiredReplicas: number;
  readyReplicas: number;
  image: string;
  status: 'Running' | 'Pending' | 'CrashLoopBackOff' | 'Degraded';
  cpuMillicores: number;
  memoryMi: number;
}

export interface ContainerInstance {
  id: string;
  name: string;
  image: string;
  nodeId: string;
  state: 'running' | 'exited' | 'restarting';
  ports: string[];
  uptimeSec: number;
}

export interface IamPolicy {
  id: string;
  principal: string;
  provider: CloudProvider;
  effect: 'Allow' | 'Deny';
  actions: string[];
  resourceScope: string;
  leastPrivilegeScore: number;
}

export interface InfrastructureState {
  regions: SimulatedRegion[];
  vpcs: Array<{ id: string; name: string; cidr: string; provider: CloudProvider; regionId: string }>;
  nodes: ComputeNode[];
  links: NetworkLink[];
  workloads: K8sWorkload[];
  containers: ContainerInstance[];
  iamPolicies: IamPolicy[];
}

export type PipelineProvider = 'github-actions' | 'tekton' | 'argo-workflows';

export interface PipelineStageNode {
  id: string;
  name: string;
  needs: string[];
  condition?: 'always' | 'on-success' | 'on-failure';
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'skipped' | 'suspended';
  durationTicks: number;
  elapsedTicks: number;
  logs: string[];
}

export interface CanonicalPipelineRun {
  id: string;
  name: string;
  provider: PipelineProvider;
  branch: string;
  commitSha: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  jobs: PipelineStageNode[];
}

export interface TerraformResourceChange {
  address: string;
  provider: CloudProvider;
  action: 'create' | 'update' | 'delete' | 'no-op';
  summary: string;
}

export interface TerraformPlanModel {
  planId: string;
  formatVersion: '1.2';
  workspace: string;
  applied: boolean;
  resourceChanges: TerraformResourceChange[];
}

export interface GitCommitRecord {
  sha: string;
  branch: string;
  author: string;
  message: string;
  simulationTimeMs: number;
}

export interface DevOpsState {
  activeBranch: string;
  cleanWorkingTree: boolean;
  modifiedFiles: string[];
  commits: GitCommitRecord[];
  pipelines: CanonicalPipelineRun[];
  terraformPlan: TerraformPlanModel;
}

export interface OTelLogRecord {
  id: string;
  simulationTimeMs: number;
  severity: 'INFO' | 'WARN' | 'ERROR';
  serviceName: string;
  traceId: string;
  body: string;
  attributes: Record<string, string | number | boolean>;
}

export interface OTelMetricPoint {
  name: string;
  unit: string;
  value: number;
  resourceId: string;
  simulationTimeMs: number;
}

export interface OTelSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  serviceName: string;
  operationName: string;
  durationMs: number;
  status: 'OK' | 'ERROR';
  simulationTimeMs: number;
}

export interface ActiveAlert {
  id: string;
  severity: 'warning' | 'critical';
  title: string;
  sourceId: string;
  acknowledged: boolean;
  triggeredAtMs: number;
  rootCauseHint: string;
}

export interface ObservabilityState {
  logs: OTelLogRecord[];
  metrics: OTelMetricPoint[];
  traces: OTelSpan[];
  alerts: ActiveAlert[];
}

export interface FirewallRule {
  id: string;
  vendor: 'paloalto' | 'cisco' | 'aws-sg';
  priority: number;
  sourceCidr: string;
  destinationPort: string;
  protocol: 'TCP' | 'UDP' | 'ICMP';
  action: 'ALLOW' | 'DENY';
  hitCount: number;
}

export interface SecurityEventRecord {
  id: string;
  simulationTimeMs: number;
  sourceIp: string;
  targetNodeId: string;
  category: 'port-scan' | 'brute-force' | 'policy-violation' | 'lateral-probe';
  severity: 'low' | 'medium' | 'high' | 'critical';
  blocked: boolean;
  detail: string;
}

export interface DetectionRule {
  id: string;
  name: string;
  mitreTechnique: string;
  enabled: boolean;
  matchCount: number;
}

export interface SecurityIncident {
  id: string;
  title: string;
  severity: 'medium' | 'high' | 'critical';
  status: 'open' | 'investigating' | 'contained' | 'resolved';
  targetNodeId: string;
  detectedByRuleId: string;
  createdAtMs: number;
  notes: string[];
}

export interface CybersecurityState {
  firewallRules: FirewallRule[];
  securityTelemetry: SecurityEventRecord[];
  siemRules: DetectionRule[];
  incidents: SecurityIncident[];
}

export interface DocumentationState {
  generatedAtStateVersion: number;
  generatedAtSequence: number;
  architectureMermaid: string;
  sections: Array<{
    id: string;
    title: string;
    summary: string;
    rows: Array<{ resource: string; provider: string; status: string; detail: string }>;
  }>;
}

export interface LabObjective {
  id: string;
  title: string;
  description: string;
  hintCommand: string;
  completed: boolean;
}

export interface LabScenario {
  id: string;
  title: string;
  domain: 'infrastructure' | 'devops' | 'cybersecurity' | 'observability';
  difficulty: 'Foundations' | 'Intermediate' | 'Operations';
  summary: string;
  objectives: LabObjective[];
}

export interface LearningState {
  activeScenarioId: string;
  scenarios: LabScenario[];
}

export type ExecutionMode = 'simulated' | 'isolated-local';

export interface SimulationClockState {
  status: 'paused' | 'running';
  speedMultiplier: 0.5 | 1 | 2 | 5 | 10;
  simulationTimeMs: number;
  tickCount: number;
  seed: number;
}

export interface AuthoritativeSimulationState {
  schemaVersion: '1.0.0';
  labId: string;
  stateVersion: number;
  lastSequenceNumber: number;
  executionMode: ExecutionMode;
  clock: SimulationClockState;
  domains: {
    infrastructure: InfrastructureState;
    devops: DevOpsState;
    observability: ObservabilityState;
    cybersecurity: CybersecurityState;
    documentation: DocumentationState;
    learning: LearningState;
  };
}

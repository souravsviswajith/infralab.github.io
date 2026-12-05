import type {
  AuthoritativeSimulationState,
  DocumentationState,
  LabScenario,
} from '@infralab/domain-models';

export function buildDynamicDocumentation(
  state: AuthoritativeSimulationState
): DocumentationState {
  const { infrastructure, devops, cybersecurity } = state.domains;
  const nodeLines = infrastructure.nodes.map(
    (n) => `  ${n.id.replace(/-/g, '_')}["${n.name}<br/>${n.provider.toUpperCase()} · ${n.health.toUpperCase()}"]`
  );
  const linkLines = infrastructure.links.map((l) => {
    const src = l.sourceId.replace(/-/g, '_');
    const dst = l.targetId.replace(/-/g, '_');
    const arrow = l.partitioned ? '-. PARTITIONED .->' : `-->|"${l.latencyMs}ms"|`;
    return `  ${src} ${arrow} ${dst}`;
  });

  const architectureMermaid = ['graph LR', ...nodeLines, ...linkLines].join('\n');

  return {
    generatedAtStateVersion: state.stateVersion,
    generatedAtSequence: state.lastSequenceNumber,
    architectureMermaid,
    sections: [
      {
        id: 'doc-compute',
        title: 'Compute & Orchestration Inventory',
        summary: `Auto-generated at stateVersion ${state.stateVersion} (${infrastructure.nodes.length} nodes, ${infrastructure.workloads.length} workloads).`,
        rows: infrastructure.nodes.map((n) => ({
          resource: n.name,
          provider: `${n.provider.toUpperCase()} (${n.os})`,
          status: n.health.toUpperCase(),
          detail: `${n.ipAddress} · CPU ${n.cpuPct}% · MEM ${n.memoryPct}%`,
        })),
      },
      {
        id: 'doc-devops',
        title: 'CI/CD & Infrastructure as Code State',
        summary: `Active branch ${devops.activeBranch} · Terraform plan ${devops.terraformPlan.applied ? 'applied' : 'pending'} (${devops.terraformPlan.resourceChanges.length} changes).`,
        rows: devops.pipelines.map((p) => ({
          resource: p.name,
          provider: p.provider,
          status: p.status.toUpperCase(),
          detail: `${p.jobs.filter((j) => j.status === 'succeeded').length}/${p.jobs.length} stages completed`,
        })),
      },
      {
        id: 'doc-security',
        title: 'Firewall & SIEM Posture',
        summary: `${cybersecurity.firewallRules.length} active firewall rules · ${cybersecurity.incidents.filter((i) => i.status !== 'resolved').length} open incidents.`,
        rows: cybersecurity.firewallRules.map((r) => ({
          resource: `${r.vendor.toUpperCase()} #${r.priority}`,
          provider: `${r.protocol}/${r.destinationPort}`,
          status: r.action,
          detail: `Source ${r.sourceCidr} · ${r.hitCount} hits`,
        })),
      },
    ],
  };
}

export function evaluateLearningScenarios(
  state: AuthoritativeSimulationState
): LabScenario[] {
  const { infrastructure, devops, cybersecurity, observability } = state.domains;
  const apiGw = infrastructure.workloads.find((w) => w.name === 'api-gateway');
  const anyPartitioned = infrastructure.links.some((l) => l.partitioned);
  const allNodesHealthy = infrastructure.nodes.every((n) => n.health === 'healthy');
  const openIncidents = cybersecurity.incidents.filter((i) => i.status !== 'resolved');
  const hasDenyRuleForScanner = cybersecurity.firewallRules.some(
    (r) => r.action === 'DENY' && r.sourceCidr.startsWith('203.0.113.')
  );
  const hasSuccessfulPipeline = devops.pipelines.some((p) => p.status === 'succeeded');
  const unackedAlerts = observability.alerts.filter((a) => !a.acknowledged);

  return [
    {
      id: 'lab-k8s-resilience',
      title: '01. Kubernetes Resilience & Scaling',
      domain: 'infrastructure',
      difficulty: 'Foundations',
      summary:
        'Scale simulated Kubernetes workloads and maintain healthy node quorum across hybrid Linux and Windows nodes.',
      objectives: [
        {
          id: 'obj-scale-apigw',
          title: 'Scale api-gateway to at least 3 ready replicas',
          description: 'Use kubectl scale or the Infrastructure panel to scale api-gateway.',
          hintCommand: 'kubectl scale deployment/api-gateway --replicas=3',
          completed: Boolean(apiGw && apiGw.desiredReplicas >= 3 && apiGw.readyReplicas >= 3),
        },
        {
          id: 'obj-nodes-healthy',
          title: 'Verify all compute & network nodes report healthy status',
          description: 'Recover any degraded or offline node using restart controls or CLI.',
          hintCommand: 'kubectl get nodes',
          completed: allNodesHealthy,
        },
      ],
    },
    {
      id: 'lab-network-failover',
      title: '02. Multi-Region Link Fault & Recovery',
      domain: 'observability',
      difficulty: 'Intermediate',
      summary:
        'Observe how a simulated backbone link partition propagates OTel trace errors and alerts, then heal and acknowledge.',
      objectives: [
        {
          id: 'obj-heal-links',
          title: 'Restore all network links (0 active partitions)',
          description: 'Ensure backbone links between edge firewall, core router, and workers are connected.',
          hintCommand: 'infralab link heal link-fw-core',
          completed: !anyPartitioned,
        },
        {
          id: 'obj-ack-alerts',
          title: 'Acknowledge active observability alerts',
          description: 'Triage and acknowledge alerts in the Observability console.',
          hintCommand: 'infralab alerts ack-all',
          completed: unackedAlerts.length === 0,
        },
      ],
    },
    {
      id: 'lab-devops-gitops',
      title: '03. Terraform Plan & CI/CD Pipeline Execution',
      domain: 'devops',
      difficulty: 'Intermediate',
      summary:
        'Inspect machine-readable Terraform JSON plan changes, apply them deterministically, and run the GitHub Actions DAG.',
      objectives: [
        {
          id: 'obj-tf-apply',
          title: 'Apply simulated Terraform plan',
          description: 'Review resource_changes and run terraform apply in the terminal or DevOps tab.',
          hintCommand: 'terraform apply',
          completed: devops.terraformPlan.applied,
        },
        {
          id: 'obj-ci-pass',
          title: 'Complete a CI/CD pipeline run with status succeeded',
          description: 'Trigger and step/run the deployment workflow until all stages pass.',
          hintCommand: 'infralab pipeline run gha-deploy-prod',
          completed: hasSuccessfulPipeline,
        },
      ],
    },
    {
      id: 'lab-siem-purple',
      title: '04. Zero-Trust Firewall & SIEM Incident Containment',
      domain: 'cybersecurity',
      difficulty: 'Operations',
      summary:
        'Block simulated hostile scanning traffic (203.0.113.0/24) on the Palo Alto firewall and resolve open SIEM incidents.',
      objectives: [
        {
          id: 'obj-fw-deny',
          title: 'Add a DENY firewall policy blocking 203.0.113.0/24',
          description: 'Use the Security tab or CLI to block the simulated external probe CIDR.',
          hintCommand: 'pan-os deny 203.0.113.0/24 443',
          completed: hasDenyRuleForScanner,
        },
        {
          id: 'obj-resolve-incidents',
          title: 'Resolve all open security incidents',
          description: 'Investigate and mark simulated SIEM incidents as resolved.',
          hintCommand: 'infralab incident resolve inc-101',
          completed: openIncidents.length === 0,
        },
      ],
    },
  ];
}

export function createInitialSimulationState(seed = 104729): AuthoritativeSimulationState {
  const base: AuthoritativeSimulationState = {
    schemaVersion: '1.0.0',
    labId: 'infralab-core-sandbox',
    stateVersion: 1,
    lastSequenceNumber: 0,
    executionMode: 'simulated',
    clock: {
      status: 'running',
      speedMultiplier: 1,
      simulationTimeMs: 0,
      tickCount: 0,
      seed,
    },
    domains: {
      infrastructure: {
        regions: [
          {
            id: 'reg-aws-us-east',
            name: 'AWS us-east-1 (Simulated N. Virginia)',
            provider: 'aws',
            code: 'us-east-1',
            lat: 39.0438,
            lng: -77.4874,
            health: 'healthy',
            latencyMs: 14,
            packetLossPct: 0,
            simulatedOnly: true,
          },
          {
            id: 'reg-gcp-asia-south',
            name: 'GCP asia-south1 (Simulated Mumbai)',
            provider: 'gcp',
            code: 'asia-south1',
            lat: 19.076,
            lng: 72.8777,
            health: 'healthy',
            latencyMs: 28,
            packetLossPct: 0,
            simulatedOnly: true,
          },
          {
            id: 'reg-azure-eu-central',
            name: 'Azure germanywestcentral (Simulated Frankfurt)',
            provider: 'azure',
            code: 'germanywestcentral',
            lat: 50.1109,
            lng: 8.6821,
            health: 'healthy',
            latencyMs: 36,
            packetLossPct: 0,
            simulatedOnly: true,
          },
          {
            id: 'reg-ibm-us-south',
            name: 'IBM Cloud us-south (Simulated Dallas)',
            provider: 'ibm',
            code: 'us-south',
            lat: 32.7767,
            lng: -96.797,
            health: 'healthy',
            latencyMs: 22,
            packetLossPct: 0,
            simulatedOnly: true,
          },
        ],
        vpcs: [
          {
            id: 'vpc-prod-core',
            name: 'vpc-prod-hybrid-01',
            cidr: '10.24.0.0/16',
            provider: 'aws',
            regionId: 'reg-aws-us-east',
          },
          {
            id: 'vpc-asia-edge',
            name: 'vpc-gcp-asia-edge',
            cidr: '10.48.0.0/16',
            provider: 'gcp',
            regionId: 'reg-gcp-asia-south',
          },
        ],
        nodes: [
          {
            id: 'edge-fw-paloalto',
            name: 'edge-fw-pa01',
            provider: 'paloalto',
            regionId: 'reg-aws-us-east',
            vpcId: 'vpc-prod-core',
            role: 'firewall',
            os: 'linux',
            cpuPct: 24,
            memoryPct: 38,
            diskPct: 22,
            health: 'healthy',
            ipAddress: '10.24.0.10',
            position3d: [-6, 0, 0],
          },
          {
            id: 'core-rtr-cisco',
            name: 'core-rtr-iosxe01',
            provider: 'cisco',
            regionId: 'reg-aws-us-east',
            vpcId: 'vpc-prod-core',
            role: 'router',
            os: 'linux',
            cpuPct: 19,
            memoryPct: 31,
            diskPct: 18,
            health: 'healthy',
            ipAddress: '10.24.0.1',
            position3d: [-2, 0, 0],
          },
          {
            id: 'k8s-cp-01',
            name: 'k8s-control-01',
            provider: 'gcp',
            regionId: 'reg-gcp-asia-south',
            vpcId: 'vpc-asia-edge',
            role: 'k8s-control',
            os: 'linux',
            cpuPct: 32,
            memoryPct: 48,
            diskPct: 35,
            health: 'healthy',
            ipAddress: '10.48.1.10',
            position3d: [2, 0, -2.5],
          },
          {
            id: 'k8s-wk-01',
            name: 'k8s-worker-01',
            provider: 'aws',
            regionId: 'reg-aws-us-east',
            vpcId: 'vpc-prod-core',
            role: 'k8s-worker',
            os: 'linux',
            cpuPct: 46,
            memoryPct: 54,
            diskPct: 41,
            health: 'healthy',
            ipAddress: '10.24.2.21',
            position3d: [2.5, 0, 2.5],
          },
          {
            id: 'k8s-wk-02',
            name: 'k8s-worker-02',
            provider: 'azure',
            regionId: 'reg-azure-eu-central',
            vpcId: 'vpc-prod-core',
            role: 'k8s-worker',
            os: 'linux',
            cpuPct: 41,
            memoryPct: 49,
            diskPct: 38,
            health: 'healthy',
            ipAddress: '10.24.2.22',
            position3d: [6.2, 0, 0.5],
          },
          {
            id: 'win-ad-db-01',
            name: 'win-sql-core01',
            provider: 'ibm',
            regionId: 'reg-ibm-us-south',
            vpcId: 'vpc-prod-core',
            role: 'database',
            os: 'windows',
            cpuPct: 28,
            memoryPct: 58,
            diskPct: 52,
            health: 'healthy',
            ipAddress: '10.24.4.40',
            position3d: [6.2, 0, -3.2],
          },
        ],
        links: [
          {
            id: 'link-fw-core',
            sourceId: 'edge-fw-paloalto',
            targetId: 'core-rtr-cisco',
            bandwidthMbps: 10000,
            throughputMbps: 1840,
            latencyMs: 2,
            packetLossPct: 0,
            partitioned: false,
            encrypted: true,
          },
          {
            id: 'link-core-cp',
            sourceId: 'core-rtr-cisco',
            targetId: 'k8s-cp-01',
            bandwidthMbps: 10000,
            throughputMbps: 920,
            latencyMs: 14,
            packetLossPct: 0,
            partitioned: false,
            encrypted: true,
          },
          {
            id: 'link-core-wk1',
            sourceId: 'core-rtr-cisco',
            targetId: 'k8s-wk-01',
            bandwidthMbps: 10000,
            throughputMbps: 2450,
            latencyMs: 6,
            packetLossPct: 0,
            partitioned: false,
            encrypted: true,
          },
          {
            id: 'link-wk1-wk2',
            sourceId: 'k8s-wk-01',
            targetId: 'k8s-wk-02',
            bandwidthMbps: 5000,
            throughputMbps: 1310,
            latencyMs: 24,
            packetLossPct: 0,
            partitioned: false,
            encrypted: true,
          },
          {
            id: 'link-cp-db',
            sourceId: 'k8s-cp-01',
            targetId: 'win-ad-db-01',
            bandwidthMbps: 5000,
            throughputMbps: 780,
            latencyMs: 19,
            packetLossPct: 0,
            partitioned: false,
            encrypted: true,
          },
        ],
        workloads: [
          {
            id: 'wl-api-gw',
            name: 'api-gateway',
            namespace: 'prod',
            nodeId: 'k8s-wk-01',
            desiredReplicas: 2,
            readyReplicas: 2,
            image: 'ghcr.io/infralab/api-gateway:1.14.2',
            status: 'Running',
            cpuMillicores: 280,
            memoryMi: 512,
          },
          {
            id: 'wl-otel',
            name: 'otel-collector',
            namespace: 'observability',
            nodeId: 'k8s-wk-02',
            desiredReplicas: 2,
            readyReplicas: 2,
            image: 'otel/opentelemetry-collector:0.104.0',
            status: 'Running',
            cpuMillicores: 190,
            memoryMi: 384,
          },
          {
            id: 'wl-siem',
            name: 'siem-correlator',
            namespace: 'security',
            nodeId: 'k8s-cp-01',
            desiredReplicas: 1,
            readyReplicas: 1,
            image: 'ghcr.io/infralab/siem-engine:2.3.0',
            status: 'Running',
            cpuMillicores: 220,
            memoryMi: 640,
          },
        ],
        containers: [
          {
            id: 'ctr-envoy',
            name: 'envoy-ingress',
            image: 'envoyproxy/envoy:v1.31',
            nodeId: 'k8s-wk-01',
            state: 'running',
            ports: ['80:8080', '443:8443'],
            uptimeSec: 18420,
          },
          {
            id: 'ctr-pg-sim',
            name: 'postgres-ledger-sim',
            image: 'postgres:16-alpine',
            nodeId: 'win-ad-db-01',
            state: 'running',
            ports: ['5432:5432'],
            uptimeSec: 42110,
          },
        ],
        iamPolicies: [
          {
            id: 'iam-k8s-deployer',
            principal: 'role/ci-deployer',
            provider: 'aws',
            effect: 'Allow',
            actions: ['eks:DescribeCluster', 'ec2:DescribeInstances'],
            resourceScope: 'vpc-prod-core/*',
            leastPrivilegeScore: 94,
          },
          {
            id: 'iam-gcp-telemetry',
            principal: 'sa/otel-reader@sim-lab.iam',
            provider: 'gcp',
            effect: 'Allow',
            actions: ['monitoring.timeSeries.create', 'logging.logEntries.create'],
            resourceScope: 'projects/sim-lab',
            leastPrivilegeScore: 98,
          },
        ],
      },
      devops: {
        activeBranch: 'main',
        cleanWorkingTree: true,
        modifiedFiles: [],
        commits: [
          {
            sha: 'a91f4c2',
            branch: 'main',
            author: 'ops-bot',
            message: 'chore(iac): add zero-trust ingress policy for multi-region mesh',
            simulationTimeMs: 0,
          },
        ],
        pipelines: [
          {
            id: 'gha-deploy-prod',
            name: 'Deploy Hybrid Mesh (GitHub Actions)',
            provider: 'github-actions',
            branch: 'main',
            commitSha: 'a91f4c2',
            status: 'queued',
            jobs: [
              {
                id: 'job-lint',
                name: 'validate-manifests',
                needs: [],
                condition: 'on-success',
                status: 'queued',
                durationTicks: 2,
                elapsedTicks: 0,
                logs: ['Waiting for runner in simulated pool...'],
              },
              {
                id: 'job-tf-plan',
                name: 'terraform-plan-json',
                needs: ['job-lint'],
                condition: 'on-success',
                status: 'queued',
                durationTicks: 2,
                elapsedTicks: 0,
                logs: ['Blocked on validate-manifests'],
              },
              {
                id: 'job-rollout',
                name: 'k8s-canary-rollout',
                needs: ['job-tf-plan'],
                condition: 'on-success',
                status: 'queued',
                durationTicks: 3,
                elapsedTicks: 0,
                logs: ['Blocked on terraform-plan-json'],
              },
            ],
          },
          {
            id: 'tekton-sec-scan',
            name: 'Container Security Scan (Tekton TaskRun)',
            provider: 'tekton',
            branch: 'main',
            commitSha: 'a91f4c2',
            status: 'succeeded',
            jobs: [
              {
                id: 'task-sbom',
                name: 'generate-sbom',
                needs: [],
                status: 'succeeded',
                durationTicks: 2,
                elapsedTicks: 2,
                logs: ['SBOM verified (0 critical CVEs)'],
              },
            ],
          },
        ],
        terraformPlan: {
          planId: 'plan-2026-001',
          formatVersion: '1.2',
          workspace: 'prod-hybrid',
          applied: false,
          resourceChanges: [
            {
              address: 'aws_security_group_rule.allow_mesh_tls',
              provider: 'aws',
              action: 'create',
              summary: 'Add TCP/443 mTLS ingress between vpc-prod-core and vpc-asia-edge',
            },
            {
              address: 'google_compute_firewall.telemetry_egress',
              provider: 'gcp',
              action: 'update',
              summary: 'Tighten OTel collector destination CIDR to 10.24.2.0/24',
            },
            {
              address: 'azurerm_kubernetes_cluster_node_pool.spot_backup',
              provider: 'azure',
              action: 'no-op',
              summary: 'Desired node pool count matches simulated state (2 nodes)',
            },
          ],
        },
      },
      observability: {
        logs: [
          {
            id: 'log-init-1',
            simulationTimeMs: 0,
            severity: 'INFO',
            serviceName: 'simulation-core',
            traceId: 'tr-0001',
            body: 'Authoritative simulation topology initialized (6 nodes, 5 links).',
            attributes: { executionMode: 'simulated' },
          },
        ],
        metrics: [
          {
            name: 'infralab.mesh.throughput_mbps',
            unit: 'Mbps',
            value: 7300,
            resourceId: 'core-rtr-cisco',
            simulationTimeMs: 0,
          },
        ],
        traces: [
          {
            traceId: 'tr-0001',
            spanId: 'sp-gw-1',
            serviceName: 'api-gateway',
            operationName: 'HTTP GET /v1/health',
            durationMs: 12,
            status: 'OK',
            simulationTimeMs: 0,
          },
          {
            traceId: 'tr-0001',
            spanId: 'sp-db-1',
            parentSpanId: 'sp-gw-1',
            serviceName: 'win-sql-core01',
            operationName: 'SELECT pg_is_in_recovery()',
            durationMs: 4,
            status: 'OK',
            simulationTimeMs: 0,
          },
        ],
        alerts: [
          {
            id: 'alert-init-probe',
            severity: 'warning',
            title: 'Simulated External Port Probe Detected on edge-fw-pa01',
            sourceId: 'edge-fw-paloalto',
            acknowledged: false,
            triggeredAtMs: 0,
            rootCauseHint: 'Block 203.0.113.0/24 or triage incident inc-101.',
          },
        ],
      },
      cybersecurity: {
        firewallRules: [
          {
            id: 'fw-10',
            vendor: 'paloalto',
            priority: 100,
            sourceCidr: '10.24.0.0/16',
            destinationPort: '443',
            protocol: 'TCP',
            action: 'ALLOW',
            hitCount: 1420,
          },
          {
            id: 'fw-20',
            vendor: 'cisco',
            priority: 200,
            sourceCidr: '10.48.0.0/16',
            destinationPort: '5432',
            protocol: 'TCP',
            action: 'ALLOW',
            hitCount: 612,
          },
          {
            id: 'fw-30',
            vendor: 'aws-sg',
            priority: 900,
            sourceCidr: '0.0.0.0/0',
            destinationPort: '22',
            protocol: 'TCP',
            action: 'DENY',
            hitCount: 84,
          },
        ],
        securityTelemetry: [
          {
            id: 'sec-ev-1',
            simulationTimeMs: 0,
            sourceIp: '203.0.113.44',
            targetNodeId: 'edge-fw-paloalto',
            category: 'port-scan',
            severity: 'medium',
            blocked: false,
            detail: 'Simulated TCP SYN scan on port 443 from RFC-5737 test range 203.0.113.44',
          },
        ],
        siemRules: [
          {
            id: 'siem-rule-scan',
            name: 'External SYN Scan Against Edge Perimeter',
            mitreTechnique: 'T1046 Network Service Discovery',
            enabled: true,
            matchCount: 1,
          },
          {
            id: 'siem-rule-lateral',
            name: 'Unencrypted East-West Lateral Probe',
            mitreTechnique: 'T1021 Remote Services',
            enabled: true,
            matchCount: 0,
          },
        ],
        incidents: [
          {
            id: 'inc-101',
            title: 'Simulated Edge Port Scan (203.0.113.44)',
            severity: 'medium',
            status: 'open',
            targetNodeId: 'edge-fw-paloalto',
            detectedByRuleId: 'siem-rule-scan',
            createdAtMs: 0,
            notes: ['Matched SIEM rule T1046 against simulated edge-fw-pa01 telemetry.'],
          },
        ],
      },
      documentation: {
        generatedAtStateVersion: 1,
        generatedAtSequence: 0,
        architectureMermaid: '',
        sections: [],
      },
      learning: {
        activeScenarioId: 'lab-k8s-resilience',
        scenarios: [],
      },
    },
  };

  base.domains.documentation = buildDynamicDocumentation(base);
  base.domains.learning.scenarios = evaluateLearningScenarios(base);
  return base;
}

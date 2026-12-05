import type {
  TerminalExecutionRequest,
  TerminalExecutionResult,
} from '@infralab/simulation-contracts';
import type { SimulationEvent } from '@infralab/event-contracts';
import { SimulationEngine } from '@infralab/simulation-core';

function makeCmdId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function executeSimulatedTerminalCommand(
  engine: SimulationEngine,
  req: TerminalExecutionRequest
): { result: TerminalExecutionResult; events: SimulationEvent[] } {
  const raw = req.command.trim();
  const tokens = raw.split(/\s+/).filter(Boolean);
  const bin = (tokens[0] ?? '').toLowerCase();
  const args = tokens.slice(1);
  const snap = engine.getSnapshot();
  const activeNode =
    snap.domains.infrastructure.nodes.find((n) => n.id === req.activeNodeId) ??
    snap.domains.infrastructure.nodes[0];

  const promptHost = activeNode ? activeNode.name : 'infralab-sim';
  const shellPrompt =
    req.shellContext === 'windows'
      ? `PS C:\\InfraLab\\${promptHost}>`
      : `ops@${promptHost}:~$`;

  const emittedEvents: SimulationEvent[] = [];
  const runCmd = (commandType: any, payload: Record<string, unknown> = {}) => {
    const res = engine.dispatch({
      commandId: makeCmdId('term'),
      correlationId: makeCmdId('corr'),
      actor: { uid: 'terminal-user', surface: 'terminal' },
      commandType,
      payload,
    });
    emittedEvents.push(...res.events);
    return res;
  };

  if (bin === 'help' || bin === '?') {
    return {
      events: [],
      result: {
        exitCode: 0,
        shellPrompt,
        emittedEventsCount: 0,
        stateVersion: snap.stateVersion,
        stderr: [],
        stdout: [
          'InfraLab Simulated Engineering CLI (mode: SIMULATED — no real cloud resources affected)',
          '  kubectl get nodes | get pods | scale deployment/<name> --replicas=<n>',
          '  docker ps',
          '  git status | log',
          '  terraform plan | show -json | apply',
          '  ansible-playbook site.yml',
          '  pan-os deny <cidr> <port> | show security rules',
          '  infralab status | tick [n] | pause | resume | node fail <id> | node restart <id>',
          '  infralab link partition <id> | link heal <id> | pipeline run <id> | alerts ack-all | incident resolve <id>',
          '  uname -a | systeminfo | ping <node>',
        ],
      },
    };
  }

  if (bin === 'kubectl') {
    const sub = args[0];
    if (sub === 'get' && (args[1] === 'nodes' || args[1] === 'no')) {
      const header = 'NAME               PROVIDER   OS       STATUS     CPU    MEM    IP';
      const rows = snap.domains.infrastructure.nodes.map(
        (n) =>
          `${n.name.padEnd(18)} ${n.provider.padEnd(10)} ${n.os.padEnd(8)} ${n.health.toUpperCase().padEnd(10)} ${String(n.cpuPct + '%').padEnd(6)} ${String(n.memoryPct + '%').padEnd(6)} ${n.ipAddress}`
      );
      return {
        events: [],
        result: { exitCode: 0, shellPrompt, emittedEventsCount: 0, stateVersion: snap.stateVersion, stderr: [], stdout: [header, ...rows] },
      };
    }
    if (sub === 'get' && (args[1] === 'pods' || args[1] === 'po' || args[1] === 'deployments')) {
      const header = 'NAMESPACE       NAME               READY   STATUS             NODE';
      const rows = snap.domains.infrastructure.workloads.map(
        (w) =>
          `${w.namespace.padEnd(15)} ${w.name.padEnd(18)} ${`${w.readyReplicas}/${w.desiredReplicas}`.padEnd(7)} ${w.status.padEnd(18)} ${w.nodeId}`
      );
      return {
        events: [],
        result: { exitCode: 0, shellPrompt, emittedEventsCount: 0, stateVersion: snap.stateVersion, stderr: [], stdout: [header, ...rows] },
      };
    }
    if (sub === 'scale') {
      const depArg = args.find((a) => a.startsWith('deployment/')) ?? args[1] ?? '';
      const name = depArg.replace('deployment/', '');
      const repArg = args.find((a) => a.startsWith('--replicas='));
      const replicas = repArg ? Number(repArg.split('=')[1]) : Number(args[2] ?? 1);
      const res = runCmd('K8S_SCALE_WORKLOAD', { name, replicas });
      if (!res.accepted) {
        return { events: [], result: { exitCode: 1, shellPrompt, emittedEventsCount: 0, stateVersion: snap.stateVersion, stdout: [], stderr: [res.error ?? 'Scale failed'] } };
      }
      runCmd('K8S_RECONCILE');
      return {
        events: emittedEvents,
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: emittedEvents.length,
          stateVersion: engine.getSnapshot().stateVersion,
          stderr: [],
          stdout: [`deployment.apps/${name} scaled to ${replicas} (simulated reconciliation triggered)`],
        },
      };
    }
    return {
      events: [],
      result: {
        exitCode: 1,
        shellPrompt,
        emittedEventsCount: 0,
        stateVersion: snap.stateVersion,
        stdout: [],
        stderr: [`kubectl: unsupported subcommand '${args.join(' ')}' in simulated environment.`],
      },
    };
  }

  if (bin === 'docker' && args[0] === 'ps') {
    const header = 'CONTAINER ID   IMAGE                        STATUS       PORTS             NAMES';
    const rows = snap.domains.infrastructure.containers.map(
      (c) =>
        `${c.id.padEnd(14)} ${c.image.slice(0, 28).padEnd(28)} ${`Up ${c.uptimeSec}s`.padEnd(12)} ${c.ports.join(',').padEnd(17)} ${c.name}`
    );
    return {
      events: [],
      result: { exitCode: 0, shellPrompt, emittedEventsCount: 0, stateVersion: snap.stateVersion, stderr: [], stdout: [header, ...rows] },
    };
  }

  if (bin === 'git') {
    if (args[0] === 'status') {
      return {
        events: [],
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: 0,
          stateVersion: snap.stateVersion,
          stderr: [],
          stdout: [
            `On branch ${snap.domains.devops.activeBranch}`,
            snap.domains.devops.cleanWorkingTree ? 'nothing to commit, working tree clean' : `modified: ${snap.domains.devops.modifiedFiles.join(', ')}`,
          ],
        },
      };
    }
    if (args[0] === 'log') {
      return {
        events: [],
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: 0,
          stateVersion: snap.stateVersion,
          stderr: [],
          stdout: snap.domains.devops.commits.map((c) => `${c.sha} (${c.branch}) ${c.message} - ${c.author}`),
        },
      };
    }
  }

  if (bin === 'terraform') {
    const plan = snap.domains.devops.terraformPlan;
    if (args[0] === 'plan') {
      return {
        events: [],
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: 0,
          stateVersion: snap.stateVersion,
          stderr: [],
          stdout: [
            `Simulated Terraform Plan (${plan.planId}, workspace: ${plan.workspace})`,
            ...plan.resourceChanges.map((rc) => `  [${rc.action.toUpperCase()}] ${rc.address} (${rc.provider}) — ${rc.summary}`),
          ],
        },
      };
    }
    if (args[0] === 'show' && args.includes('-json')) {
      return {
        events: [],
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: 0,
          stateVersion: snap.stateVersion,
          stderr: [],
          stdout: [JSON.stringify(plan, null, 2)],
        },
      };
    }
    if (args[0] === 'apply') {
      const res = runCmd('DEVOPS_APPLY_TERRAFORM');
      return {
        events: emittedEvents,
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: emittedEvents.length,
          stateVersion: res.snapshot.stateVersion,
          stderr: [],
          stdout: [`Apply complete! Simulated plan ${plan.planId} converged (0 real cloud resources created).`],
        },
      };
    }
  }

  if (bin === 'ansible-playbook') {
    return {
      events: [],
      result: {
        exitCode: 0,
        shellPrompt,
        emittedEventsCount: 0,
        stateVersion: snap.stateVersion,
        stderr: [],
        stdout: [
          `PLAY [Simulated Hybrid Fleet Convergence] **************************************`,
          ...snap.domains.infrastructure.nodes.map(
            (n) => `ok: [${n.name}] => (provider=${n.provider}, os=${n.os}, health=${n.health})`
          ),
        ],
      },
    };
  }

  if (bin === 'pan-os' || bin === 'iptables') {
    if (args[0] === 'deny' && args[1]) {
      const cidr = args[1];
      const port = args[2] ?? '443';
      const res = runCmd('SEC_ADD_FIREWALL_RULE', {
        sourceCidr: cidr,
        destinationPort: port,
        action: 'DENY',
        vendor: bin === 'pan-os' ? 'paloalto' : 'cisco',
      });
      return {
        events: emittedEvents,
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: emittedEvents.length,
          stateVersion: res.snapshot.stateVersion,
          stderr: [],
          stdout: [`Committed simulated ${bin} DENY rule for ${cidr} tcp/${port}.`],
        },
      };
    }
    return {
      events: [],
      result: {
        exitCode: 0,
        shellPrompt,
        emittedEventsCount: 0,
        stateVersion: snap.stateVersion,
        stderr: [],
        stdout: snap.domains.cybersecurity.firewallRules.map(
          (r) => `[${r.vendor}] prio=${r.priority} ${r.action} ${r.protocol}/${r.destinationPort} src=${r.sourceCidr} hits=${r.hitCount}`
        ),
      },
    };
  }

  if (bin === 'infralab') {
    const [sub, act, target] = args;
    if (sub === 'status') {
      return {
        events: [],
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: 0,
          stateVersion: snap.stateVersion,
          stderr: [],
          stdout: [
            `labId=${snap.labId} mode=${snap.executionMode.toUpperCase()} stateVersion=${snap.stateVersion} seq=${snap.lastSequenceNumber}`,
            `clock=${snap.clock.status} speed=${snap.clock.speedMultiplier}x simTime=${snap.clock.simulationTimeMs}ms ticks=${snap.clock.tickCount}`,
          ],
        },
      };
    }
    if (sub === 'tick') {
      const steps = Number(act ?? 1);
      const res = runCmd('SIM_STEP', { steps });
      return {
        events: emittedEvents,
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: emittedEvents.length,
          stateVersion: res.snapshot.stateVersion,
          stderr: [],
          stdout: [`Advanced simulation clock by ${steps} tick(s) -> simTime=${res.snapshot.clock.simulationTimeMs}ms`],
        },
      };
    }
    if (sub === 'pause' || sub === 'resume') {
      const res = runCmd(sub === 'pause' ? 'SIM_PAUSE' : 'SIM_PLAY');
      return {
        events: emittedEvents,
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: emittedEvents.length,
          stateVersion: res.snapshot.stateVersion,
          stderr: [],
          stdout: [`Simulation clock ${res.snapshot.clock.status}.`],
        },
      };
    }
    if (sub === 'node' && (act === 'fail' || act === 'restart') && target) {
      const res = runCmd(act === 'fail' ? 'INFRA_FAIL_NODE' : 'INFRA_RESTART_NODE', { nodeId: target });
      return {
        events: emittedEvents,
        result: {
          exitCode: res.accepted ? 0 : 1,
          shellPrompt,
          emittedEventsCount: emittedEvents.length,
          stateVersion: res.snapshot.stateVersion,
          stdout: res.accepted ? [`Node ${target} updated.`] : [],
          stderr: res.accepted ? [] : [res.error ?? 'Node command failed'],
        },
      };
    }
    if (sub === 'link' && (act === 'partition' || act === 'heal') && target) {
      const res = runCmd(act === 'partition' ? 'INFRA_PARTITION_LINK' : 'INFRA_HEAL_LINK', { linkId: target });
      return {
        events: emittedEvents,
        result: {
          exitCode: res.accepted ? 0 : 1,
          shellPrompt,
          emittedEventsCount: emittedEvents.length,
          stateVersion: res.snapshot.stateVersion,
          stdout: res.accepted ? [`Link ${target} ${act}ed.`] : [],
          stderr: res.accepted ? [] : [res.error ?? 'Link command failed'],
        },
      };
    }
    if (sub === 'pipeline' && act === 'run') {
      const res = runCmd('DEVOPS_TRIGGER_PIPELINE', { pipelineId: target ?? 'gha-deploy-prod' });
      return {
        events: emittedEvents,
        result: {
          exitCode: res.accepted ? 0 : 1,
          shellPrompt,
          emittedEventsCount: emittedEvents.length,
          stateVersion: res.snapshot.stateVersion,
          stdout: res.accepted ? [`Triggered simulated pipeline ${target ?? 'gha-deploy-prod'}.`] : [],
          stderr: res.accepted ? [] : [res.error ?? 'Pipeline failed'],
        },
      };
    }
    if (sub === 'alerts' && act === 'ack-all') {
      const res = runCmd('OBS_ACK_ALERT', { alertId: 'all' });
      return {
        events: emittedEvents,
        result: {
          exitCode: 0,
          shellPrompt,
          emittedEventsCount: emittedEvents.length,
          stateVersion: res.snapshot.stateVersion,
          stderr: [],
          stdout: ['All observability alerts acknowledged.'],
        },
      };
    }
    if (sub === 'incident' && act === 'resolve' && target) {
      const res = runCmd('SEC_UPDATE_INCIDENT', { incidentId: target, status: 'resolved' });
      return {
        events: emittedEvents,
        result: {
          exitCode: res.accepted ? 0 : 1,
          shellPrompt,
          emittedEventsCount: emittedEvents.length,
          stateVersion: res.snapshot.stateVersion,
          stdout: res.accepted ? [`Incident ${target} marked resolved.`] : [],
          stderr: res.accepted ? [] : [res.error ?? 'Incident update failed'],
        },
      };
    }
  }

  if (bin === 'uname' || bin === 'systeminfo') {
    return {
      events: [],
      result: {
        exitCode: 0,
        shellPrompt,
        emittedEventsCount: 0,
        stateVersion: snap.stateVersion,
        stderr: [],
        stdout:
          req.shellContext === 'windows'
            ? [
                `Host Name:                 ${promptHost}`,
                `OS Name:                   Simulated Windows Server 2025 Datacenter`,
                `System Model:              InfraLab Virtual Compute (${activeNode?.provider.toUpperCase() ?? 'SIM'})`,
                `IP Address:                ${activeNode?.ipAddress ?? '10.24.0.10'}`,
              ]
            : [`Linux ${promptHost} 6.8.0-infralab-sim #1 SMP x86_64 GNU/Linux (${activeNode?.provider.toUpperCase() ?? 'SIM'})`],
      },
    };
  }

  if (bin === 'ping' && args[0]) {
    const targetNode = snap.domains.infrastructure.nodes.find((n) => n.id === args[0] || n.name === args[0]);
    if (!targetNode) {
      return { events: [], result: { exitCode: 1, shellPrompt, emittedEventsCount: 0, stateVersion: snap.stateVersion, stdout: [], stderr: [`ping: unknown simulated host ${args[0]}`] } };
    }
    const reachable = targetNode.health !== 'offline';
    return {
      events: [],
      result: {
        exitCode: reachable ? 0 : 1,
        shellPrompt,
        emittedEventsCount: 0,
        stateVersion: snap.stateVersion,
        stderr: reachable ? [] : [`Request timed out: ${targetNode.name} (${targetNode.ipAddress}) is offline.`],
        stdout: reachable
          ? [
              `PING ${targetNode.name} (${targetNode.ipAddress}): 56 data bytes`,
              `64 bytes from ${targetNode.ipAddress}: icmp_seq=1 ttl=64 time=4.2 ms (simulated)`,
            ]
          : [],
      },
    };
  }

  return {
    events: [],
    result: {
      exitCode: 127,
      shellPrompt,
      emittedEventsCount: 0,
      stateVersion: snap.stateVersion,
      stdout: [],
      stderr: [`${bin || 'command'}: command not supported in simulated environment. Type 'help' for supported tools.`],
    },
  };
}

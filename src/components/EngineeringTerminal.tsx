import React, { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import type { ComputeNode } from '@infralab/domain-models';
import type { TerminalExecutionResult } from '@infralab/simulation-contracts';

interface EngineeringTerminalProps {
  nodes: ComputeNode[];
  onRunCommand: (
    command: string,
    shellContext: 'linux' | 'windows',
    activeNodeId?: string
  ) => Promise<TerminalExecutionResult>;
}

const QUICK_COMMANDS = [
  'help',
  'kubectl get nodes',
  'kubectl get pods',
  'kubectl scale deployment/api-gateway --replicas=3',
  'terraform show -json',
  'terraform apply',
  'pan-os deny 203.0.113.0/24 443',
  'infralab status',
];

export const EngineeringTerminal: React.FC<EngineeringTerminalProps> = ({
  nodes,
  onRunCommand,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const [shellContext, setShellContext] = useState<'linux' | 'windows'>('linux');
  const [activeNodeId, setActiveNodeId] = useState<string>(nodes[0]?.id ?? 'edge-fw-paloalto');

  const shellContextRef = useRef(shellContext);
  const activeNodeRef = useRef(activeNodeId);
  const onRunCommandRef = useRef(onRunCommand);
  shellContextRef.current = shellContext;
  activeNodeRef.current = activeNodeId;
  onRunCommandRef.current = onRunCommand;

  const getPromptString = () => {
    const host =
      nodes.find((n) => n.id === activeNodeRef.current)?.name ?? 'infralab-sim';
    return shellContextRef.current === 'windows'
      ? `PS C:\\InfraLab\\${host}> `
      : `ops@${host}:~$ `;
  };

  const executeLine = async (cmdText: string) => {
    const term = terminalRef.current;
    if (!term) return;
    const trimmed = cmdText.trim();
    if (!trimmed) {
      term.write(`\r\n${getPromptString()}`);
      return;
    }

    try {
      const result = await onRunCommandRef.current(
        trimmed,
        shellContextRef.current,
        activeNodeRef.current
      );
      term.write('\r\n');
      for (const line of result.stdout) {
        term.writeln(line);
      }
      for (const errLine of result.stderr) {
        term.writeln(`\x1b[31m${errLine}\x1b[0m`);
      }
      term.write(`${result.shellPrompt} `);
    } catch (err) {
      term.writeln(
        `\r\n\x1b[31mTerminal error: ${err instanceof Error ? err.message : 'failed'}\x1b[0m`
      );
      term.write(getPromptString());
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"JetBrains Mono", ui-monospace, monospace',
      fontSize: 13,
      lineHeight: 1.4,
      theme: {
        background: '#090d14',
        foreground: '#e2e8f0',
        cursor: '#22d3ee',
        selectionBackground: 'rgba(34, 211, 238, 0.25)',
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    fitAddon.fit();

    term.writeln(
      '\x1b[36mInfraLab Simulated Engineering Shell (mode: SIMULATED — authoritative backend state)\x1b[0m'
    );
    term.writeln("Type 'help' or select a quick command above.");
    term.write(getPromptString());

    let lineBuffer = '';
    const history: string[] = [];
    let historyIdx = -1;

    const disposable = term.onData((data) => {
      if (data === '\r') {
        const toRun = lineBuffer;
        if (toRun.trim()) {
          history.unshift(toRun);
          historyIdx = -1;
        }
        lineBuffer = '';
        void executeLine(toRun);
      } else if (data === '\u007f') {
        if (lineBuffer.length > 0) {
          lineBuffer = lineBuffer.slice(0, -1);
          term.write('\b \b');
        }
      } else if (data === '\x1b[A') {
        if (historyIdx + 1 < history.length) {
          historyIdx += 1;
          const nextCmd = history[historyIdx];
          term.write('\r\x1b[K' + getPromptString() + nextCmd);
          lineBuffer = nextCmd;
        }
      } else if (data === '\x1b[B') {
        if (historyIdx > 0) {
          historyIdx -= 1;
          const nextCmd = history[historyIdx];
          term.write('\r\x1b[K' + getPromptString() + nextCmd);
          lineBuffer = nextCmd;
        } else {
          historyIdx = -1;
          term.write('\r\x1b[K' + getPromptString());
          lineBuffer = '';
        }
      } else if (data >= ' ' && data !== '\x7f') {
        lineBuffer += data;
        term.write(data);
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      fitAddon.fit();
    });
    resizeObserver.observe(container);

    terminalRef.current = term;
    fitAddonRef.current = fitAddon;

    return () => {
      disposable.dispose();
      resizeObserver.disconnect();
      term.dispose();
    };
  }, []);

  const runQuickCommand = (cmd: string) => {
    const term = terminalRef.current;
    if (term) {
      term.write(cmd);
    }
    void executeLine(cmd);
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-[#090d14] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-800 bg-slate-900/70">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold text-slate-200 whitespace-nowrap">
            Simulated Engineering Terminal
          </span>
          <select
            aria-label="Target node"
            value={activeNodeId}
            onChange={(e) => setActiveNodeId(e.target.value)}
            className="px-2.5 py-1 text-xs rounded bg-slate-950 border border-slate-700 text-slate-200"
          >
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name} ({n.provider.toUpperCase()})
              </option>
            ))}
          </select>
          <div className="flex items-center rounded bg-slate-950 border border-slate-700 p-0.5">
            {(['linux', 'windows'] as const).map((ctx) => (
              <button
                key={ctx}
                type="button"
                onClick={() => setShellContext(ctx)}
                className={`px-2.5 py-0.5 text-xs rounded capitalize whitespace-nowrap ${
                  shellContext === ctx
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {ctx === 'linux' ? 'Linux Bash' : 'PowerShell'}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => terminalRef.current?.clear()}
          className="px-2.5 py-1 text-xs rounded border border-slate-700 text-slate-300 hover:bg-slate-800 whitespace-nowrap"
        >
          Clear Output
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-slate-800/80 bg-slate-950/60">
        {QUICK_COMMANDS.map((cmd) => (
          <button
            key={cmd}
            type="button"
            onClick={() => runQuickCommand(cmd)}
            className="px-2.5 py-1 text-[11px] font-mono rounded bg-slate-900 border border-slate-800 text-cyan-300 hover:border-cyan-600/60 whitespace-nowrap"
          >
            {cmd}
          </button>
        ))}
      </div>

      <div ref={containerRef} className="w-full h-[300px]" />
    </div>
  );
};

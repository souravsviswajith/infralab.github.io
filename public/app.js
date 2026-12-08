const terminalForm = document.querySelector('#terminal-form');
const terminalInput = document.querySelector('#terminal-input');
const terminalOutput = document.querySelector('#terminal-output');

const previewResponses = new Map([
  ['help', `Available preview commands:
  status
  kubectl get pods
  terraform plan
  docker ps
  tail -n 5 /var/log/infra/events.log
  clear

These commands return sample output only. Nothing is sent to a real system.`],
  ['status', `environment   healthy     ·  simulated-prod
resources     7           ·  3 services
pipeline      succeeded   ·  deploy/api-v2
telemetry     connected   ·  metrics, logs, traces
last event    4s ago      ·  deployment/api-v2`],
  ['kubectl get pods', `NAME                         READY   STATUS    RESTARTS   AGE
api-7c9d8b6d5f-k2p4m         2/2     Running   0          12m
worker-6f5d84b7c9-q8n2v     1/1     Running   0          12m
telemetry-collector-4j6dk    1/1     Running   0          11m`],
  ['kubectl get pods -n platform', `NAME                         READY   STATUS    RESTARTS   AGE
api-7c9d8b6d5f-k2p4m         2/2     Running   0          12m
worker-6f5d84b7c9-q8n2v     1/1     Running   0          12m
telemetry-collector-4j6dk    1/1     Running   0          11m`],
  ['terraform plan', `Plan: 2 to add, 1 to change, 0 to destroy.

  + module.api   simulated_service.api
  ~ module.edge  simulated_network.route_table

Preview only — no provider APIs are called.`],
  ['docker ps', `CONTAINER ID   IMAGE                 STATUS          NAMES
51bc7f92a1d0   infralab/api:2.4      Up 12 minutes   api
b20a49a2d938   infralab/worker:1.8   Up 12 minutes   worker
cb3f6e71a5fd   infralab/otel:0.9     Up 11 minutes   telemetry`],
  ['tail -n 5 /var/log/infra/events.log', `09:41:02  pipeline.deploy      succeeded    api-v2
09:41:01  service.health       healthy      api
09:40:58  config.apply         completed    edge-route
09:40:42  metric.threshold     resolved     api-latency
09:40:39  topology.sync        completed    shared-state`]
]);

function appendTerminalEntry(command) {
  if (!terminalOutput) return;

  const prompt = document.createElement('div');
  prompt.className = 'terminal-command';

  const user = document.createElement('span');
  user.className = 'terminal-prompt';
  user.textContent = 'ops@infralab';

  const path = document.createElement('span');
  path.className = 'terminal-path';
  path.textContent = '~/platform';

  const dollar = document.createElement('span');
  dollar.className = 'terminal-dollar';
  dollar.textContent = '$';

  const enteredCommand = document.createElement('code');
  enteredCommand.textContent = command;
  prompt.append(user, path, dollar, enteredCommand);

  const result = document.createElement('pre');
  result.className = 'terminal-result';
  const normalizedCommand = command.trim().toLowerCase().replace(/\s+/g, ' ');
  result.textContent = previewResponses.get(normalizedCommand)
    ?? `Command not available in this preview: ${command}\nType "help" to see the sample commands.`;

  terminalOutput.append(prompt, result);
  while (terminalOutput.children.length > 38) {
    terminalOutput.removeChild(terminalOutput.firstElementChild);
  }
  terminalOutput.scrollTop = terminalOutput.scrollHeight;
}

function runPreviewCommand(value) {
  const command = value.trim();
  if (!command || !terminalOutput) return;

  if (command.toLowerCase() === 'clear') {
    terminalOutput.replaceChildren();
    terminalInput?.focus();
    return;
  }

  appendTerminalEntry(command);
}

if (terminalForm && terminalInput && terminalOutput) {
  terminalForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runPreviewCommand(terminalInput.value);
    terminalInput.value = '';
  });

  document.querySelectorAll('[data-command]').forEach((button) => {
    button.addEventListener('click', () => {
      const command = button.dataset.command ?? '';
      runPreviewCommand(command);
      terminalInput.value = '';
    });
  });
}

import { Router } from 'express';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { simulationEngine } from './simulation.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ChatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'model']),
        text: z.string().min(1).max(8000),
      })
    )
    .min(1)
    .max(30),
  model: z
    .enum([
      'gemini-4-hydrogen',
      'gemini-3.1-flash-lite',
      'gemini-4-neon',
      'gemini-4-carbon',
    ])
    .default('gemini-4-hydrogen'),
  groundingMode: z.enum(['none', 'search', 'maps']).default('none'),
  persona: z
    .enum(['architect', 'secops', 'devops', 'instructor'])
    .default('architect'),
  includeSimulationContext: z.boolean().default(true),
  userLocation: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
});

const TranscribeRequestSchema = z.object({
  audioBase64: z.string().min(8).max(16_000_000),
  mimeType: z.string().min(3).max(100).default('audio/webm'),
});

const PERSONA_PROMPTS: Record<string, string> = {
  architect:
    'You are a Principal Cloud & Infrastructure Architect assisting in InfraLab. Emphasize multi-region resilience, zero-cost simulation accuracy, and clear command steps.',
  secops:
    'You are a Defensive SecOps & Incident Response Engineer in InfraLab. Guide firewall hardening, SIEM triage, and MITRE ATT&CK containment inside the simulated lab.',
  devops:
    'You are a Senior DevOps & Platform Engineer in InfraLab. Help troubleshoot Kubernetes deployments, Terraform plans, Ansible playbooks, and CI/CD DAG failures.',
  instructor:
    'You are a patient Infrastructure Engineering Instructor in InfraLab. Explain root causes step-by-step and suggest safe simulated CLI commands users can run.',
};

function buildSimulationSummary(): string {
  const snap = simulationEngine.getSnapshot();
  const { infrastructure, devops, observability, cybersecurity, learning } = snap.domains;
  return JSON.stringify({
    executionMode: snap.executionMode,
    stateVersion: snap.stateVersion,
    clock: snap.clock,
    nodes: infrastructure.nodes.map((n) => ({
      id: n.id,
      name: n.name,
      provider: n.provider,
      os: n.os,
      health: n.health,
      cpuPct: n.cpuPct,
    })),
    partitionedLinks: infrastructure.links.filter((l) => l.partitioned).map((l) => l.id),
    workloads: infrastructure.workloads.map((w) => ({
      name: w.name,
      ready: `${w.readyReplicas}/${w.desiredReplicas}`,
      status: w.status,
    })),
    terraformApplied: devops.terraformPlan.applied,
    unackedAlerts: observability.alerts.filter((a) => !a.acknowledged).map((a) => a.title),
    openIncidents: cybersecurity.incidents.filter((i) => i.status !== 'resolved').map((i) => i.id),
    activeScenarioId: learning.activeScenarioId,
  });
}

export function createAiRouter(): Router {
  const router = Router();

  router.post('/chat', async (req, res) => {
    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid chat request.', details: parsed.error.flatten() });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets to enable the AI Assistant.',
      });
      return;
    }

    const { messages, model, groundingMode, persona, includeSimulationContext, userLocation } =
      parsed.data;

    // Grounding tools must run with compatible model and never mix googleMaps with googleSearch
    const activeModel = groundingMode === 'none' ? model : 'gemini-4-hydrogen';
    const systemParts = [
      PERSONA_PROMPTS[persona] ?? PERSONA_PROMPTS.architect,
      'Always clearly distinguish simulated lab resources from real cloud infrastructure. Keep answers concise and actionable.',
    ];
    if (includeSimulationContext) {
      systemParts.push(`Live authoritative simulation snapshot: ${buildSimulationSummary()}`);
    }

    const config: Record<string, unknown> = {
      systemInstruction: systemParts.join('\n\n'),
    };

    if (groundingMode === 'search') {
      config.tools = [{ googleSearch: {} }];
    } else if (groundingMode === 'maps') {
      config.tools = [{ googleMaps: {} }];
      if (userLocation) {
        config.toolConfig = {
          retrievalConfig: {
            latLng: {
              latitude: userLocation.latitude,
              longitude: userLocation.longitude,
            },
          },
        };
      }
    } else if (activeModel === 'gemini-4-carbon' || activeModel === 'gemini-4-neon') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.MEDIUM };
    }

    try {
      const response = await ai.models.generateContent({
        model: activeModel,
        contents: messages.map((m) => ({
          role: m.role,
          parts: [{ text: m.text }],
        })),
        config,
      });

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const citations = rawChunks
        .map((chunk: any) => {
          if (chunk.web?.uri) {
            return {
              kind: 'web' as const,
              title: chunk.web.title || chunk.web.uri,
              uri: chunk.web.uri,
            };
          }
          if (chunk.maps?.uri) {
            return {
              kind: 'maps' as const,
              title: chunk.maps.title || 'Google Maps Place',
              uri: chunk.maps.uri,
              snippets:
                chunk.maps.placeAnswerSources?.reviewSnippets?.map((s: any) => s.snippet) ?? [],
            };
          }
          return null;
        })
        .filter(Boolean);

      res.json({
        model: activeModel,
        text: response.text ?? '',
        citations,
      });
    } catch (error: unknown) {
      console.error('Gemini chat API error:', error);
      const msg = error instanceof Error ? error.message : 'Gemini API request failed.';
      const status = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') ? 429 : 502;
      res.status(status).json({
        error:
          status === 429
            ? 'Gemini API quota or tier limit reached. Select a billing-enabled key in Settings > Secrets for Gemini 4 Carbon/Neon or wait before retrying.'
            : msg,
      });
    }
  });

  router.post('/transcribe', async (req, res) => {
    const parsed = TranscribeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid audio transcription payload.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets to enable audio transcription.',
      });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: parsed.data.mimeType,
                data: parsed.data.audioBase64,
              },
            },
            {
              text: 'Transcribe the spoken infrastructure engineering command or question accurately without extra commentary.',
            },
          ],
        },
      });
      res.json({ transcript: (response.text ?? '').trim() });
    } catch (error: unknown) {
      console.error('Gemini audio transcription error:', error);
      const msg = error instanceof Error ? error.message : 'Audio transcription failed.';
      res.status(502).json({ error: msg });
    }
  });

  return router;
}

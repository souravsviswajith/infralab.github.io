import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  createUserCheckpoint,
  deleteUserCheckpoint,
  getOrCreateUser,
  getUserCheckpointById,
  listUserCheckpoints,
  listUserProgress,
  upsertUserProgress,
} from '../db/repository.ts';
import { simulationEngine } from './simulation.ts';

const CreateCheckpointSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(400).default(''),
});

export function createPersistenceRouter(onSnapshotRestored?: () => void): Router {
  const router = Router();

  router.get('/checkpoints', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? `${uid}@users.local`;
      await getOrCreateUser(uid, email, req.user!.name ?? null);
      const checkpoints = await listUserCheckpoints(uid);
      res.json({ checkpoints });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to load checkpoints.';
      res.status(500).json({ error: message });
    }
  });

  router.post('/checkpoints', requireAuth, async (req: AuthRequest, res) => {
    const parsed = CreateCheckpointSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Checkpoint title is required (max 120 chars).' });
      return;
    }

    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? `${uid}@users.local`;
      const snapshot = simulationEngine.getSnapshot();
      const checkpoint = await createUserCheckpoint(uid, email, {
        title: parsed.data.title,
        description: parsed.data.description,
        stateVersion: snapshot.stateVersion,
        snapshotJson: JSON.stringify(snapshot),
      });
      res.status(201).json({ checkpoint });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to save checkpoint.';
      res.status(500).json({ error: message });
    }
  });

  router.post('/checkpoints/:id/restore', requireAuth, async (req: AuthRequest, res) => {
    const checkpointId = Number(req.params.id);
    if (!Number.isInteger(checkpointId) || checkpointId <= 0) {
      res.status(400).json({ error: 'Invalid checkpoint identifier.' });
      return;
    }

    try {
      const uid = req.user!.uid;
      const checkpoint = await getUserCheckpointById(uid, checkpointId);
      if (!checkpoint) {
        res.status(404).json({ error: 'Checkpoint not found.' });
        return;
      }

      const parsedSnapshot = JSON.parse(checkpoint.snapshotJson);
      simulationEngine.restoreSnapshot(parsedSnapshot);
      onSnapshotRestored?.();
      res.json({ snapshot: simulationEngine.getSnapshot() });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to restore checkpoint.';
      res.status(500).json({ error: message });
    }
  });

  router.delete('/checkpoints/:id', requireAuth, async (req: AuthRequest, res) => {
    const checkpointId = Number(req.params.id);
    if (!Number.isInteger(checkpointId) || checkpointId <= 0) {
      res.status(400).json({ error: 'Invalid checkpoint identifier.' });
      return;
    }

    try {
      const removed = await deleteUserCheckpoint(req.user!.uid, checkpointId);
      if (!removed) {
        res.status(404).json({ error: 'Checkpoint not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to delete checkpoint.';
      res.status(500).json({ error: message });
    }
  });

  router.get('/progress', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? `${uid}@users.local`;
      await getOrCreateUser(uid, email, req.user!.name ?? null);
      const progress = await listUserProgress(uid);
      res.json({ progress });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to load lab progress.';
      res.status(500).json({ error: message });
    }
  });

  router.post('/progress/sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? `${uid}@users.local`;
      const scenarios = simulationEngine.getSnapshot().domains.learning.scenarios;
      const saved = [];
      for (const scenario of scenarios) {
        const completedCount = scenario.objectives.filter((o) => o.completed).length;
        const row = await upsertUserProgress(uid, email, {
          scenarioId: scenario.id,
          completedCount,
          totalCount: scenario.objectives.length,
        });
        saved.push(row);
      }
      res.json({ progress: saved });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to sync lab progress.';
      res.status(500).json({ error: message });
    }
  });

  return router;
}

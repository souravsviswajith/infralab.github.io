import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { labCheckpoints, labProgress, users } from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null
) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName ?? null,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Unable to synchronize user profile.', { cause: error });
  }
}

export async function listUserCheckpoints(uid: string) {
  try {
    return await db
      .select({
        id: labCheckpoints.id,
        title: labCheckpoints.title,
        description: labCheckpoints.description,
        stateVersion: labCheckpoints.stateVersion,
        snapshotJson: labCheckpoints.snapshotJson,
        createdAt: labCheckpoints.createdAt,
      })
      .from(labCheckpoints)
      .innerJoin(users, eq(labCheckpoints.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(labCheckpoints.createdAt))
      .limit(25);
  } catch (error) {
    console.error('Database query failed in listUserCheckpoints:', error);
    throw new Error('Unable to load lab checkpoints.', { cause: error });
  }
}

export async function createUserCheckpoint(
  uid: string,
  email: string,
  input: {
    title: string;
    description: string;
    stateVersion: number;
    snapshotJson: string;
  }
) {
  try {
    const userRecord = await getOrCreateUser(uid, email);
    const inserted = await db
      .insert(labCheckpoints)
      .values({
        userId: userRecord.id,
        title: input.title,
        description: input.description,
        stateVersion: input.stateVersion,
        snapshotJson: input.snapshotJson,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Database query failed in createUserCheckpoint:', error);
    throw new Error('Unable to save lab checkpoint.', { cause: error });
  }
}

export async function getUserCheckpointById(uid: string, checkpointId: number) {
  try {
    const rows = await db
      .select({
        id: labCheckpoints.id,
        title: labCheckpoints.title,
        description: labCheckpoints.description,
        stateVersion: labCheckpoints.stateVersion,
        snapshotJson: labCheckpoints.snapshotJson,
        createdAt: labCheckpoints.createdAt,
      })
      .from(labCheckpoints)
      .innerJoin(users, eq(labCheckpoints.userId, users.id))
      .where(and(eq(labCheckpoints.id, checkpointId), eq(users.uid, uid)))
      .limit(1);

    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed in getUserCheckpointById:', error);
    throw new Error('Unable to read checkpoint.', { cause: error });
  }
}

export async function deleteUserCheckpoint(uid: string, checkpointId: number) {
  try {
    const userRows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    const userRecord = userRows[0];
    if (!userRecord) return false;

    const deleted = await db
      .delete(labCheckpoints)
      .where(
        and(
          eq(labCheckpoints.id, checkpointId),
          eq(labCheckpoints.userId, userRecord.id)
        )
      )
      .returning({ id: labCheckpoints.id });

    return deleted.length > 0;
  } catch (error) {
    console.error('Database query failed in deleteUserCheckpoint:', error);
    throw new Error('Unable to delete checkpoint.', { cause: error });
  }
}

export async function listUserProgress(uid: string) {
  try {
    return await db
      .select({
        id: labProgress.id,
        scenarioId: labProgress.scenarioId,
        completedCount: labProgress.completedCount,
        totalCount: labProgress.totalCount,
        updatedAt: labProgress.updatedAt,
      })
      .from(labProgress)
      .innerJoin(users, eq(labProgress.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(labProgress.updatedAt))
      .limit(50);
  } catch (error) {
    console.error('Database query failed in listUserProgress:', error);
    throw new Error('Unable to load scenario progress.', { cause: error });
  }
}

export async function upsertUserProgress(
  uid: string,
  email: string,
  input: {
    scenarioId: string;
    completedCount: number;
    totalCount: number;
  }
) {
  try {
    const userRecord = await getOrCreateUser(uid, email);
    const existing = await db
      .select()
      .from(labProgress)
      .where(
        and(
          eq(labProgress.userId, userRecord.id),
          eq(labProgress.scenarioId, input.scenarioId)
        )
      )
      .limit(1);

    if (existing[0]) {
      const updated = await db
        .update(labProgress)
        .set({
          completedCount: input.completedCount,
          totalCount: input.totalCount,
          updatedAt: new Date(),
        })
        .where(eq(labProgress.id, existing[0].id))
        .returning();
      return updated[0];
    }

    const inserted = await db
      .insert(labProgress)
      .values({
        userId: userRecord.id,
        scenarioId: input.scenarioId,
        completedCount: input.completedCount,
        totalCount: input.totalCount,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Database query failed in upsertUserProgress:', error);
    throw new Error('Unable to save scenario progress.', { cause: error });
  }
}

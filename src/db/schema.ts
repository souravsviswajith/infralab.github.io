import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const labCheckpoints = pgTable('lab_checkpoints', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  stateVersion: integer('state_version').notNull(),
  snapshotJson: text('snapshot_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const labProgress = pgTable('lab_progress', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  scenarioId: text('scenario_id').notNull(),
  completedCount: integer('completed_count').notNull(),
  totalCount: integer('total_count').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  checkpoints: many(labCheckpoints),
  progress: many(labProgress),
}));

export const labCheckpointsRelations = relations(labCheckpoints, ({ one }) => ({
  owner: one(users, {
    fields: [labCheckpoints.userId],
    references: [users.id],
  }),
}));

export const labProgressRelations = relations(labProgress, ({ one }) => ({
  owner: one(users, {
    fields: [labProgress.userId],
    references: [users.id],
  }),
}));

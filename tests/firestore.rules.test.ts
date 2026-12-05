import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const rulesPath = resolve(process.cwd(), 'firestore.rules');
const draftPath = resolve(process.cwd(), 'DRAFT_firestore.rules');
const blueprintPath = resolve(process.cwd(), 'firebase-blueprint.json');

function loadActiveRules(): string {
  try {
    return readFileSync(rulesPath, 'utf8');
  } catch {
    return readFileSync(draftPath, 'utf8');
  }
}

describe('Firestore Security Rules & Blueprint Invariants', () => {
  it('defines match blocks for every collection in firebase-blueprint.json', () => {
    const blueprint = JSON.parse(readFileSync(blueprintPath, 'utf8')) as {
      firestore: Record<string, unknown>;
    };
    const rules = loadActiveRules();
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toContain('match /{document=**} {\n      allow read, write: if false;\n    }');

    for (const collectionPath of Object.keys(blueprint.firestore)) {
      expect(rules).toContain(`match ${collectionPath}`);
    }
  });

  it('enforces the Dirty Dozen security invariants (PII isolation, ID poisoning, shadow fields, email verification, query enforcer)', () => {
    const rules = loadActiveRules();

    // 1 & 5 & 6: PII isolation & no blanket list
    expect(rules).toContain('match /userPrivate/{userId}');
    expect(rules).toContain('allow list: if false;');

    // 2 & 9: Identity integrity & immutable ownerId/createdAt
    expect(rules).toContain('data.ownerId == request.auth.uid');
    expect(rules).toContain('incoming().ownerId == existing().ownerId');
    expect(rules).toContain('incoming().createdAt == existing().createdAt');

    // 3 & 12: Shadow field & privilege escalation blocking
    expect(rules).toContain("data.keys().hasOnly(['uid', 'displayName', 'updatedAt'])");
    expect(rules).toContain("data.keys().hasOnly(['id', 'ownerId', 'title', 'markdown', 'tags', 'stateVersion', 'createdAt', 'updatedAt'])");
    expect(rules).toContain("affectedKeys().hasOnly(['title', 'markdown', 'tags', 'stateVersion', 'updatedAt'])");

    // 4: Verified email enforcement
    expect(rules).toContain('request.auth.token.email_verified == true');

    // 7: Path ID poisoning guard
    expect(rules).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
    expect(rules).toContain('isValidId(noteId)');

    // 8: Temporal integrity
    expect(rules).toContain('incoming().createdAt == request.time');
    expect(rules).toContain('data.updatedAt == request.time');

    // 10 & 11: Array & string size bounds
    expect(rules).toContain('tags.size() <= 10');
    expect(rules).toContain('data.markdown.size() <= 50000');
    expect(rules).toContain('allow list: if isSignedIn() && resource.data.ownerId == request.auth.uid;');
  });
});

import { db } from "./connection.js";

console.log("===== INITIALISATION MESSAGERIE UNITÉ 360 =====");

db.exec(`
CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL
        CHECK (type IN ('private', 'organization')),
    organization_id TEXT,
    participant_one_id TEXT,
    participant_two_id TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CHECK (
        (
            type = 'private'
            AND organization_id IS NULL
            AND participant_one_id IS NOT NULL
            AND participant_two_id IS NOT NULL
            AND participant_one_id < participant_two_id
        )
        OR
        (
            type = 'organization'
            AND organization_id IS NOT NULL
            AND participant_one_id IS NULL
            AND participant_two_id IS NULL
        )
    ),

    FOREIGN KEY (organization_id) REFERENCES organizations(id),
    FOREIGN KEY (participant_one_id) REFERENCES users(id),
    FOREIGN KEY (participant_two_id) REFERENCES users(id),
    FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_private_pair
ON conversations(participant_one_id, participant_two_id)
WHERE type = 'private';

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_organization
ON conversations(organization_id)
WHERE type = 'organization';

CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    content TEXT NOT NULL
        CHECK (length(trim(content)) BETWEEN 1 AND 5000),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (conversation_id)
        REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id)
        REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_date
ON messages(conversation_id, created_at);

CREATE INDEX IF NOT EXISTS idx_messages_sender
ON messages(sender_id);
`);

console.log("Tables conversations et messages vérifiées.");
console.log("Index de messagerie vérifiés.");

db.close();

console.log("Initialisation terminée.");

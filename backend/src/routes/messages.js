import express from "express";
import { randomUUID } from "node:crypto";
import { db } from "../db/connection.js";
import { authenticate } from "../middleware/authenticate.js";

const router = express.Router();

router.use(authenticate);

function hasActiveMembership(userId, organizationId) {
  return Boolean(db.prepare(`
    SELECT 1
    FROM memberships
    WHERE user_id = ?
      AND organization_id = ?
      AND status = 'active'
  `).get(userId, organizationId));
}

function hasAcceptedConnection(userOne, userTwo) {
  return Boolean(db.prepare(`
    SELECT 1
    FROM connections
    WHERE status = 'accepted'
      AND (
        (requester_id = ? AND recipient_id = ?)
        OR
        (requester_id = ? AND recipient_id = ?)
      )
  `).get(userOne, userTwo, userTwo, userOne));
}

function getConversationAccess(conversationId, userId) {
  const conversation = db.prepare(`
    SELECT * FROM conversations WHERE id = ?
  `).get(conversationId);

  if (!conversation) {
    return { error: "Conversation introuvable.", status: 404 };
  }

  if (conversation.type === "private") {
    const isParticipant =
      conversation.participant_one_id === userId ||
      conversation.participant_two_id === userId;

    if (!isParticipant) {
      return { error: "Accès interdit à cette conversation.", status: 403 };
    }

    const otherUserId =
      conversation.participant_one_id === userId
        ? conversation.participant_two_id
        : conversation.participant_one_id;

    const otherUser = db.prepare(`
      SELECT id FROM users WHERE id = ? AND status = 'active'
    `).get(otherUserId);

    if (!otherUser || !hasAcceptedConnection(userId, otherUserId)) {
      return {
        error: "Cette conversation nécessite une connexion active et acceptée.",
        status: 403
      };
    }

    return { conversation };
  }

  if (!hasActiveMembership(userId, conversation.organization_id)) {
    return {
      error: "Votre adhésion active ne permet pas d'accéder à ce groupe.",
      status: 403
    };
  }

  return { conversation };
}

// LISTER LES CONVERSATIONS ACCESSIBLES
router.get("/conversations", (req, res) => {
  try {
    const userId = req.user.id;

    const privateConversations = db.prepare(`
      SELECT
        c.id,
        c.type,
        c.created_at AS createdAt,
        u.id AS otherUserId,
        u.username AS otherUsername,
        u.full_name AS otherFullName,
        (
          SELECT m.content
          FROM messages m
          WHERE m.conversation_id = c.id
          ORDER BY m.created_at DESC, m.rowid DESC
          LIMIT 1
        ) AS lastMessage,
        (
          SELECT m.created_at
          FROM messages m
          WHERE m.conversation_id = c.id
          ORDER BY m.created_at DESC, m.rowid DESC
          LIMIT 1
        ) AS lastMessageAt
      FROM conversations c
      JOIN users u ON u.id = CASE
        WHEN c.participant_one_id = ? THEN c.participant_two_id
        ELSE c.participant_one_id
      END
      WHERE c.type = 'private'
        AND (c.participant_one_id = ? OR c.participant_two_id = ?)
        AND u.status = 'active'
        AND EXISTS (
          SELECT 1 FROM connections cn
          WHERE cn.status = 'accepted'
            AND (
              (cn.requester_id = ? AND cn.recipient_id = u.id)
              OR (cn.requester_id = u.id AND cn.recipient_id = ?)
            )
        )
    `).all(userId, userId, userId, userId, userId);

    const organizationConversations = db.prepare(`
      SELECT
        c.id,
        c.type,
        c.organization_id AS organizationId,
        o.name AS organizationName,
        c.created_at AS createdAt,
        (
          SELECT m.content
          FROM messages m
          WHERE m.conversation_id = c.id
          ORDER BY m.created_at DESC, m.rowid DESC
          LIMIT 1
        ) AS lastMessage,
        (
          SELECT m.created_at
          FROM messages m
          WHERE m.conversation_id = c.id
          ORDER BY m.created_at DESC, m.rowid DESC
          LIMIT 1
        ) AS lastMessageAt
      FROM conversations c
      JOIN organizations o ON o.id = c.organization_id
      JOIN memberships ms ON ms.organization_id = c.organization_id
      WHERE c.type = 'organization'
        AND ms.user_id = ?
        AND ms.status = 'active'
    `).all(userId);

    const conversations = [
      ...privateConversations,
      ...organizationConversations
    ].sort((a, b) =>
      String(b.lastMessageAt || b.createdAt)
        .localeCompare(String(a.lastMessageAt || a.createdAt))
    );

    res.json({ conversations });
  } catch (error) {
    console.error("MESSAGES LIST:", error.message);
    res.status(500).json({ error: "Impossible de charger les conversations." });
  }
});

// OUVRIR OU CREER UNE CONVERSATION PRIVEE
router.post("/private/:userId", (req, res) => {
  try {
    const currentUserId = req.user.id;
    const otherUserId = String(req.params.userId || "").trim();

    if (!otherUserId || otherUserId === currentUserId) {
      return res.status(400).json({ error: "Destinataire invalide." });
    }

    const otherUser = db.prepare(`
      SELECT id FROM users WHERE id = ? AND status = 'active'
    `).get(otherUserId);

    if (!otherUser) {
      return res.status(404).json({ error: "Membre introuvable ou inactif." });
    }

    if (!hasAcceptedConnection(currentUserId, otherUserId)) {
      return res.status(403).json({
        error: "Vous devez d'abord établir une connexion acceptée avec ce membre."
      });
    }

    const [one, two] = [currentUserId, otherUserId].sort();

    db.prepare(`
      INSERT OR IGNORE INTO conversations (
        id, type, participant_one_id, participant_two_id, created_by
      )
      VALUES (?, 'private', ?, ?, ?)
    `).run(randomUUID(), one, two, currentUserId);

    const conversation = db.prepare(`
      SELECT * FROM conversations
      WHERE type = 'private'
        AND participant_one_id = ?
        AND participant_two_id = ?
    `).get(one, two);

    res.status(200).json({ conversation });
  } catch (error) {
    console.error("MESSAGES PRIVATE:", error.message);
    res.status(500).json({ error: "Impossible d'ouvrir la conversation privée." });
  }
});

// OUVRIR OU CREER LE GROUPE D'UNE ORGANISATION
router.post("/organization/:organizationId", (req, res) => {
  try {
    const userId = req.user.id;
    const organizationId = String(req.params.organizationId || "").trim();

    if (!organizationId || !hasActiveMembership(userId, organizationId)) {
      return res.status(403).json({
        error: "Une adhésion active est nécessaire pour accéder à ce groupe."
      });
    }

    db.prepare(`
      INSERT OR IGNORE INTO conversations (
        id, type, organization_id, created_by
      )
      VALUES (?, 'organization', ?, ?)
    `).run(randomUUID(), organizationId, userId);

    const conversation = db.prepare(`
      SELECT * FROM conversations
      WHERE type = 'organization' AND organization_id = ?
    `).get(organizationId);

    res.status(200).json({ conversation });
  } catch (error) {
    console.error("MESSAGES ORGANIZATION:", error.message);
    res.status(500).json({ error: "Impossible d'ouvrir le groupe." });
  }
});

// LIRE L'HISTORIQUE
router.get("/:conversationId", (req, res) => {
  try {
    const access = getConversationAccess(req.params.conversationId, req.user.id);

    if (access.error) {
      return res.status(access.status).json({ error: access.error });
    }

    const messages = db.prepare(`
      SELECT
        m.id,
        m.conversation_id AS conversationId,
        m.sender_id AS senderId,
        u.username AS senderUsername,
        u.full_name AS senderFullName,
        m.content,
        m.created_at AS createdAt
      FROM messages m
      JOIN users u ON u.id = m.sender_id
      WHERE m.conversation_id = ?
      ORDER BY m.created_at ASC, m.rowid ASC
      LIMIT 200
    `).all(req.params.conversationId);

    res.json({ conversation: access.conversation, messages });
  } catch (error) {
    console.error("MESSAGES READ:", error.message);
    res.status(500).json({ error: "Impossible de lire les messages." });
  }
});

// ENVOYER UN MESSAGE
router.post("/:conversationId", (req, res) => {
  try {
    const access = getConversationAccess(req.params.conversationId, req.user.id);

    if (access.error) {
      return res.status(access.status).json({ error: access.error });
    }

    const content = String(req.body.content || "").trim();

    if (!content || content.length > 5000) {
      return res.status(400).json({
        error: "Le message doit contenir entre 1 et 5000 caractères."
      });
    }

    const id = randomUUID();

    db.prepare(`
      INSERT INTO messages (id, conversation_id, sender_id, content)
      VALUES (?, ?, ?, ?)
    `).run(id, req.params.conversationId, req.user.id, content);

    const message = db.prepare(`
      SELECT
        m.id,
        m.conversation_id AS conversationId,
        m.sender_id AS senderId,
        u.username AS senderUsername,
        u.full_name AS senderFullName,
        m.content,
        m.created_at AS createdAt
      FROM messages m
      JOIN users u ON u.id = m.sender_id
      WHERE m.id = ?
    `).get(id);

    res.status(201).json({ message });
  } catch (error) {
    console.error("MESSAGES SEND:", error.message);
    res.status(500).json({ error: "Impossible d'envoyer le message." });
  }
});

export default router;

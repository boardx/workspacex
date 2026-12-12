import { randomUUID } from "node:crypto";
import type { workspaceMessagingAi as AI } from "@repo/contracts";
import type { z } from "zod";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type { NotificationPublisher } from "../../application/notifications/notification-center";
import { WorkspaceMessagingError, type WorkspaceMessaging } from "../../application/workspace-messaging/messaging";
import type { WorkspacePresenceRegistry } from "../../application/workspace-messaging/presence-registry";
import {
  buildAiDigest,
  buildSmartReplies,
  extractActionCandidates,
  rewriteDraftText,
  synthesizeRoomAgentAnswer,
  translateMessageText,
  type ContextMessage,
  type WorkspaceMessagingAiService,
} from "../../application/workspace-messaging/ai-assistant";
import type { Principal } from "../../domain/principal";

interface ActionRow {
  action_id: string;
  room_id: string;
  title: string;
  assignee_user_id: string | null;
  assignee_display_name: string | null;
  due_date: string | null;
  status: "open" | "done";
  source_message_id: string | null;
  created_by_user_id: string;
  ai_generated: boolean;
  created_at: Date;
}

interface ScheduledRow {
  scheduled_id: string;
  room_id: string;
  author_user_id: string;
  text: string;
  send_at: Date;
  status: "pending" | "sent" | "cancelled";
  created_at: Date;
}

interface PollRow {
  poll_id: string;
  room_id: string;
  question: string;
  options: { optionId: string; label: string }[];
  created_by_user_id: string;
  closed: boolean;
  created_at: Date;
}

interface PollVoteRow {
  poll_id: string;
  option_id: string;
  user_id: string;
}

function projectAction(row: ActionRow): z.infer<typeof AI.WorkspaceActionItem> {
  return {
    actionId: row.action_id,
    roomId: row.room_id,
    title: row.title,
    assigneeUserId: row.assignee_user_id,
    assigneeDisplayName: row.assignee_display_name ?? null,
    dueDate: row.due_date,
    status: row.status,
    sourceMessageId: row.source_message_id,
    createdByUserId: row.created_by_user_id,
    aiGenerated: row.ai_generated,
    createdAt: row.created_at.toISOString(),
  };
}

async function callConfiguredMessagingLlm(systemPrompt: string, userPrompt: string): Promise<string | null> {
  const baseUrl = (
    process.env.KERNEL_MODEL_BASE_URL
    || process.env.OPENAI_BASE_URL
    || (process.env.OLLAMA_HOST ? `${process.env.OLLAMA_HOST.replace(/\/$/, "")}/v1` : "")
  ).replace(/\/$/, "");
  const model = process.env.KERNEL_MODEL_ID || process.env.OLLAMA_CHAT_MODEL || "";
  if (!baseUrl || !model) return null;
  const apiKey = process.env.KERNEL_MODEL_API_KEY || process.env.OPENAI_API_KEY || "ollama";
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 600,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = json.choices?.[0]?.message?.content?.trim();
    return content && content.length > 0 ? content : null;
  } catch {
    return null;
  }
}

export class PgWorkspaceMessagingAi implements WorkspaceMessagingAiService {
  constructor(
    private readonly db: DatabasePort,
    private readonly messaging: WorkspaceMessaging,
    private readonly presence: WorkspacePresenceRegistry,
    private readonly notifications?: NotificationPublisher,
  ) {}

  private async requireRoomAccess(session: TenantSession, actor: Principal, roomId: string) {
    const { rows } = await session.query(
      `SELECT 1 FROM workspace_rooms r
         LEFT JOIN workspace_room_members m
           ON m.org_id = r.org_id AND m.room_id = r.room_id AND m.user_id = $3
        WHERE r.org_id = $1 AND r.room_id = $2 AND (m.user_id IS NOT NULL OR r.kind = 'public_channel')`,
      [actor.orgId, roomId, actor.userId],
    );
    if (!rows.length) throw new WorkspaceMessagingError("ROOM_NOT_FOUND");
  }

  private async loadRecentContext(session: TenantSession, orgId: string, roomId: string, limit = 60): Promise<ContextMessage[]> {
    const { rows } = await session.query<{
      message_id: string;
      author_user_id: string;
      display_name: string | null;
      text: string;
      created_at: Date;
    }>(
      `SELECT m.message_id, m.author_user_id, c.display_name, m.text, m.created_at
         FROM workspace_messages m
         LEFT JOIN credentials c ON c.user_id = m.author_user_id
        WHERE m.org_id = $1 AND m.room_id = $2 AND m.deleted_at IS NULL
        ORDER BY m.sequence DESC LIMIT $3`,
      [orgId, roomId, limit],
    );
    return rows.reverse().map((r) => ({
      messageId: r.message_id,
      authorUserId: r.author_user_id,
      authorDisplayName: r.display_name ?? r.author_user_id,
      text: r.text,
      createdAt: r.created_at.toISOString(),
    }));
  }

  async summarizeRoom(actor: Principal, input: z.infer<typeof AI.aiOperations.summarizeRoom.in>) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const ctx = await this.loadRecentContext(session, actor.orgId, input.roomId, input.limit ?? 60);
      const digest = buildAiDigest(input.roomId, input.kind, ctx, input.notesText);
      await session.query(
        `INSERT INTO workspace_room_ai_digests (org_id, room_id, digest_id, kind, summary, decisions, highlights, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)`,
        [
          actor.orgId,
          input.roomId,
          digest.digestId,
          digest.kind,
          digest.summary,
          JSON.stringify(digest.decisions),
          JSON.stringify(digest.highlights),
          actor.userId,
        ],
      );
      return digest;
    });
  }

  async extractActions(actor: Principal, input: z.infer<typeof AI.aiOperations.extractActions.in>) {
    const items = await this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const ctx = await this.loadRecentContext(session, actor.orgId, input.roomId, 60);
      const candidates = extractActionCandidates(ctx, input.notesText);
      const created: z.infer<typeof AI.WorkspaceActionItem>[] = [];
      for (const cand of candidates) {
        const actionId = randomUUID();
        if (input.persist) {
          const { rows } = await session.query<{ created_at: Date }>(
            `INSERT INTO workspace_action_items
               (org_id, room_id, action_id, title, due_date, status, source_message_id, created_by_user_id, ai_generated)
             VALUES ($1, $2, $3, $4, $5, 'open', $6, $7, true)
             RETURNING created_at`,
            [actor.orgId, input.roomId, actionId, cand.title, cand.dueHint, cand.sourceMessageId, actor.userId],
          );
          created.push({
            actionId,
            roomId: input.roomId,
            title: cand.title,
            assigneeUserId: null,
            assigneeDisplayName: cand.assigneeHint,
            dueDate: cand.dueHint,
            status: "open",
            sourceMessageId: cand.sourceMessageId,
            createdByUserId: actor.userId,
            aiGenerated: true,
            createdAt: rows[0]!.created_at.toISOString(),
          });
        } else {
          created.push({
            actionId,
            roomId: input.roomId,
            title: cand.title,
            assigneeUserId: null,
            assigneeDisplayName: cand.assigneeHint,
            dueDate: cand.dueHint,
            status: "open",
            sourceMessageId: cand.sourceMessageId,
            createdByUserId: actor.userId,
            aiGenerated: true,
            createdAt: new Date().toISOString(),
          });
        }
      }
      return created;
    });
    return { items };
  }

  async suggestReplies(actor: Principal, input: z.infer<typeof AI.aiOperations.suggestReplies.in>) {
    const latest = input.latestText ?? (await this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const ctx = await this.loadRecentContext(session, actor.orgId, input.roomId, 1);
      return ctx.at(-1)?.text ?? "";
    }));
    return { suggestions: buildSmartReplies(latest) };
  }

  async rewriteDraft(input: z.infer<typeof AI.aiOperations.rewriteDraft.in>) {
    const toneGuide: Record<z.infer<typeof AI.AiRewriteTone>, string> = {
      professional: "Rewrite in a clear, concise, professional business tone in the same language.",
      concise: "Shorten to the core conclusion in 1-2 crisp sentences in the same language.",
      friendly: "Rewrite in a warm, collaborative team tone in the same language.",
      bilingual: "Output the original message followed by a natural, accurate English/Chinese bilingual translation.",
      bullets: "Rewrite as concise bullet points (• ...) in the same language.",
    };
    const llm = await callConfiguredMessagingLlm(
      `${toneGuide[input.tone]} Return ONLY the rewritten message text with no preamble.`,
      input.text,
    );
    return { rewritten: llm ?? rewriteDraftText(input.text, input.tone), tone: input.tone };
  }

  async translateText(input: z.infer<typeof AI.aiOperations.translateText.in>) {
    const targetName = input.targetLang === "en" ? "natural English" : "natural Simplified Chinese";
    const llm = await callConfiguredMessagingLlm(
      `Translate the user's message accurately into ${targetName}. Preserve technical terms, URLs, and @mentions. Return ONLY the translated text.`,
      input.text,
    );
    return { translated: llm ?? translateMessageText(input.text, input.targetLang), targetLang: input.targetLang };
  }

  async askRoomAgent(actor: Principal, input: z.infer<typeof AI.aiOperations.askRoomAgent.in>) {
    const ctx = await this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      return this.loadRecentContext(session, actor.orgId, input.roomId, 50);
    });
    const transcript = ctx
      .slice(-25)
      .map((m) => `${m.authorDisplayName}: ${m.text.slice(0, 300)}`)
      .join("\n");
    const llm = await callConfiguredMessagingLlm(
      "You are WorkspaceX AI assistant inside a team room. Answer concisely and accurately grounded strictly in the provided room messages. Reply in the same language as the user prompt.",
      `Room messages:\n${transcript || "(no prior messages)"}\n\nQuestion: ${input.prompt}`,
    );
    const answer = llm ? `✨ ${llm}` : synthesizeRoomAgentAnswer(input.prompt, ctx);
    const posted = await this.messaging.sendMessage(actor, {
      roomId: input.roomId,
      clientMessageId: randomUUID(),
      text: answer,
    });
    return { answer, messageId: posted.messageId };
  }

  async listActionItems(actor: Principal, roomId: string) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, roomId);
      const { rows } = await session.query<ActionRow>(
        `SELECT a.action_id, a.room_id, a.title, a.assignee_user_id, c.display_name AS assignee_display_name,
                a.due_date, a.status, a.source_message_id, a.created_by_user_id, a.ai_generated, a.created_at
           FROM workspace_action_items a
           LEFT JOIN credentials c ON c.user_id = a.assignee_user_id
          WHERE a.org_id = $1 AND a.room_id = $2
          ORDER BY (a.status = 'open') DESC, a.created_at DESC LIMIT 100`,
        [actor.orgId, roomId],
      );
      return { items: rows.map(projectAction) };
    });
  }

  async createActionItem(actor: Principal, input: z.infer<typeof AI.aiOperations.createActionItem.in>) {
    const created = await this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const actionId = randomUUID();
      const { rows } = await session.query<{ created_at: Date }>(
        `INSERT INTO workspace_action_items
           (org_id, room_id, action_id, title, assignee_user_id, due_date, status, source_message_id, created_by_user_id, ai_generated)
         VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, $8, false)
         RETURNING created_at`,
        [
          actor.orgId,
          input.roomId,
          actionId,
          input.title,
          input.assigneeUserId ?? null,
          input.dueDate ?? null,
          input.sourceMessageId ?? null,
          actor.userId,
        ],
      );
      return {
        actionId,
        roomId: input.roomId,
        title: input.title,
        assigneeUserId: input.assigneeUserId ?? null,
        assigneeDisplayName: null,
        dueDate: input.dueDate ?? null,
        status: "open" as const,
        sourceMessageId: input.sourceMessageId ?? null,
        createdByUserId: actor.userId,
        aiGenerated: false,
        createdAt: rows[0]!.created_at.toISOString(),
      };
    });

    if (created.assigneeUserId && created.assigneeUserId !== actor.userId && this.notifications) {
      await this.notifications.publish({
        orgId: actor.orgId,
        userId: created.assigneeUserId,
        kind: "task",
        title: `新待办指派：${created.title.slice(0, 80)}`,
        body: "来自工作区消息频道的行动项，请及时处理。",
        sourceKey: `ws-action:${created.actionId}:${created.assigneeUserId}`,
        actionable: true,
      }).catch(() => {});
    }
    return created;
  }

  async updateActionItem(actor: Principal, input: z.infer<typeof AI.aiOperations.updateActionItem.in>) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const { rows } = await session.query<ActionRow>(
        `UPDATE workspace_action_items
            SET status = COALESCE($4, status),
                title = COALESCE($5, title),
                assignee_user_id = CASE WHEN $6::boolean THEN $7 ELSE assignee_user_id END,
                due_date = CASE WHEN $8::boolean THEN $9 ELSE due_date END,
                updated_at = now()
          WHERE org_id = $1 AND room_id = $2 AND action_id = $3
          RETURNING action_id, room_id, title, assignee_user_id, NULL::text AS assignee_display_name,
                    due_date, status, source_message_id, created_by_user_id, ai_generated, created_at`,
        [
          actor.orgId,
          input.roomId,
          input.actionId,
          input.status ?? null,
          input.title ?? null,
          input.assigneeUserId !== undefined,
          input.assigneeUserId ?? null,
          input.dueDate !== undefined,
          input.dueDate ?? null,
        ],
      );
      if (!rows[0]) throw new WorkspaceMessagingError("MESSAGE_NOT_FOUND");
      return projectAction(rows[0]);
    });
  }

  async listScheduledMessages(actor: Principal, roomId: string) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, roomId);
      const { rows } = await session.query<ScheduledRow>(
        `SELECT scheduled_id, room_id, author_user_id, text, send_at, status, created_at
           FROM workspace_scheduled_messages
          WHERE org_id = $1 AND room_id = $2 AND author_user_id = $3 AND status = 'pending'
          ORDER BY send_at ASC LIMIT 50`,
        [actor.orgId, roomId, actor.userId],
      );
      return {
        items: rows.map((r) => ({
          scheduledId: r.scheduled_id,
          roomId: r.room_id,
          authorUserId: r.author_user_id,
          text: r.text,
          sendAt: r.send_at.toISOString(),
          status: r.status,
          createdAt: r.created_at.toISOString(),
        })),
      };
    });
  }

  async scheduleMessage(actor: Principal, input: z.infer<typeof AI.aiOperations.scheduleMessage.in>) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const scheduledId = randomUUID();
      const { rows } = await session.query<{ created_at: Date }>(
        `INSERT INTO workspace_scheduled_messages (org_id, room_id, scheduled_id, author_user_id, text, send_at, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending')
         RETURNING created_at`,
        [actor.orgId, input.roomId, scheduledId, actor.userId, input.text, input.sendAt],
      );
      return {
        scheduledId,
        roomId: input.roomId,
        authorUserId: actor.userId,
        text: input.text,
        sendAt: input.sendAt,
        status: "pending" as const,
        createdAt: rows[0]!.created_at.toISOString(),
      };
    });
  }

  async cancelScheduledMessage(actor: Principal, roomId: string, scheduledId: string): Promise<{ ok: true }> {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, roomId);
      await session.query(
        `UPDATE workspace_scheduled_messages SET status = 'cancelled'
          WHERE org_id = $1 AND room_id = $2 AND scheduled_id = $3 AND author_user_id = $4`,
        [actor.orgId, roomId, scheduledId, actor.userId],
      );
      return { ok: true };
    });
  }

  private async hydratePolls(session: TenantSession, orgId: string, roomId: string, polls: PollRow[]): Promise<z.infer<typeof AI.WorkspacePoll>[]> {
    if (polls.length === 0) return [];
    const { rows: votes } = await session.query<PollVoteRow>(
      `SELECT poll_id, option_id, user_id FROM workspace_poll_votes
        WHERE org_id = $1 AND room_id = $2 AND poll_id = ANY($3::uuid[])`,
      [orgId, roomId, polls.map((p) => p.poll_id)],
    );
    return polls.map((p) => {
      const pollVotes = votes.filter((v) => v.poll_id === p.poll_id);
      const options = (Array.isArray(p.options) ? p.options : []).map((opt) => {
        const voters = pollVotes.filter((v) => v.option_id === opt.optionId).map((v) => v.user_id);
        return { optionId: opt.optionId, label: opt.label, votes: voters.length, voterUserIds: voters };
      });
      return {
        pollId: p.poll_id,
        roomId: p.room_id,
        question: p.question,
        options,
        createdByUserId: p.created_by_user_id,
        closed: p.closed,
        totalVotes: pollVotes.length,
        createdAt: p.created_at.toISOString(),
      };
    });
  }

  async listPolls(actor: Principal, roomId: string) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, roomId);
      const { rows } = await session.query<PollRow>(
        `SELECT poll_id, room_id, question, options, created_by_user_id, closed, created_at
           FROM workspace_polls WHERE org_id = $1 AND room_id = $2 ORDER BY created_at DESC LIMIT 20`,
        [actor.orgId, roomId],
      );
      return { items: await this.hydratePolls(session, actor.orgId, roomId, rows) };
    });
  }

  async createPoll(actor: Principal, input: z.infer<typeof AI.aiOperations.createPoll.in>) {
    const poll = await this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      const pollId = randomUUID();
      const options = input.options.map((label, idx) => ({ optionId: `opt-${idx + 1}`, label }));
      const { rows } = await session.query<PollRow>(
        `INSERT INTO workspace_polls (org_id, room_id, poll_id, question, options, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)
         RETURNING poll_id, room_id, question, options, created_by_user_id, closed, created_at`,
        [actor.orgId, input.roomId, pollId, input.question, JSON.stringify(options), actor.userId],
      );
      const hydrated = await this.hydratePolls(session, actor.orgId, input.roomId, rows);
      return hydrated[0]!;
    });
    this.presence.emit(actor.orgId, {
      type: "message-updated",
      roomId: input.roomId,
      messageId: poll.pollId,
      action: "reaction",
    });
    return poll;
  }

  async votePoll(actor: Principal, input: z.infer<typeof AI.aiOperations.votePoll.in>) {
    return this.db.withTenant(actor.orgId, async (session) => {
      await this.requireRoomAccess(session, actor, input.roomId);
      await session.query(
        `INSERT INTO workspace_poll_votes (org_id, room_id, poll_id, option_id, user_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (org_id, room_id, poll_id, user_id) DO UPDATE SET option_id = EXCLUDED.option_id`,
        [actor.orgId, input.roomId, input.pollId, input.optionId, actor.userId],
      );
      const { rows } = await session.query<PollRow>(
        `SELECT poll_id, room_id, question, options, created_by_user_id, closed, created_at
           FROM workspace_polls WHERE org_id = $1 AND room_id = $2 AND poll_id = $3`,
        [actor.orgId, input.roomId, input.pollId],
      );
      if (!rows[0]) throw new WorkspaceMessagingError("MESSAGE_NOT_FOUND");
      const hydrated = await this.hydratePolls(session, actor.orgId, input.roomId, rows);
      return hydrated[0]!;
    });
  }
}

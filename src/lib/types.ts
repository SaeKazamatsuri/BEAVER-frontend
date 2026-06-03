// --- コメント関連 ---

export type CommentSource =
  | "textbox"
  | "template"
  | "ai_question"
  | "ai_question_edited"
  | "stamp"
  | "legacy_unknown";

export type CommentSubmitSource = Exclude<CommentSource, "legacy_unknown">;

export interface CommentItem {
  id: number;
  session: string;
  name: string;
  realName: string;
  text: string;
  time: string;
  stamp: string | null;
  stampPath: string | null;
  source: CommentSource;
  createdAt: string;
  reactions: ReactionSummary[];
}

export interface ReactionSummary {
  reactionKey: string;
  count: number;
  reactedByCurrentUser: boolean;
}

// --- スタンプ ---

export interface StampAsset {
  name: string;
  path: string;
}

// --- AI 生成質問 ---

export interface QuestionItem {
  id: number;
  session: string;
  text: string;
  createdAt: string;
}

// --- アンケート（poll）---
// 教員が配信したアンケートの即時表示用。AI 質問（QuestionItem）とは別系統。

export interface PollStartedPayload {
  pollId: number;
  runId: number;
  session: string;
  question: string;
  options: string[];
  durationSec: number;
  startedAt: string;
}

// 表示中のアンケート。startedAtMs は WS 受信時刻（ローカル時計）でカウントダウンの基点。
export interface ActivePoll extends PollStartedPayload {
  startedAtMs: number;
}

export interface SubmitPollAnswerPayload {
  session: string;
  pollId: number;
  runId: number;
  optionIndex: number;
  clientElapsedMs: number;
  name: string;
  realName: string;
}

// --- 参加者 ---

export interface ParticipantItem {
  name: string;
  realName: string;
  connectionCount: number;
}

export interface AuthenticatedUser {
  id: number;
  googleSub: string;
  email: string;
  name: string;
  nickname: string | null;
}

export interface MeResponse {
  user: AuthenticatedUser;
  profileComplete: boolean;
}

export interface UserNoteResponse {
  session: string;
  text: string;
  updatedAt: string | null;
}

export interface SaveNotePayload {
  session: string;
  text: string;
}

export type GeneratedQuestionStyle = "deep_dive" | "summary" | "participation";

export interface UserGeneratedQuestionItem {
  id: number;
  session: string;
  generationId: string;
  style: GeneratedQuestionStyle;
  text: string;
  selected: boolean;
  selectedCommentId: number | null;
  createdAt: string;
}

export interface GenerateQuestionsResponse {
  generationId: string;
  questions: UserGeneratedQuestionItem[];
}

export interface SelectQuestionPayload {
  session: string;
  questionId: number;
  text: string;
}

export interface RateQuestionsPayload {
  session: string;
  generationId: string;
  skipped: boolean;
  ratings: Array<{
    questionId: number;
    rating: number;
  }>;
}

export type UserQuestionInteractionAction =
  | "no_suitable_question"
  | "question_cancelled";

export interface LogUserQuestionInteractionPayload {
  session: string;
  generationId: string;
  questionId: number | null;
  action: UserQuestionInteractionAction;
}

// --- リアクション種別 ---

export interface ReactionType {
  key: string;
  label: string;
  emoji: string;
}

// --- Bootstrap レスポンス ---

export interface BootstrapResponse {
  serverSessionId: string;
  session: string;
  messages: CommentItem[];
  stamps: StampAsset[];
  questions: QuestionItem[];
  participants: ParticipantItem[];
  reactionTypes: ReactionType[];
}

// --- コメント投稿ペイロード ---

export interface CreateCommentPayload {
  session: string;
  name: string;
  realName: string;
  text: string;
  stamp: string | null;
  source: CommentSubmitSource;
}

interface UserActionLogBasePayload {
  session: string;
  name: string;
  realName: string;
  clientSessionId: string;
  occurredAt: string;
  targetType?: "comment" | "question" | "poll";
  targetId?: number;
}

export type UserActionLogPayload =
  | (UserActionLogBasePayload & {
      eventType: "session_ready" | "template_modal_opened" | "comment_draft_started";
    })
  | (UserActionLogBasePayload & {
      eventType: "page_visibility_changed" | "session_heartbeat";
      visibilityState: "visible" | "hidden";
    })
  | (UserActionLogBasePayload & {
      eventType: "template_selected" | "template_registered" | "template_deleted";
      templateText: string;
    })
  | (UserActionLogBasePayload & {
      eventType: "template_snapshot";
      templates: string[];
    })
  | (UserActionLogBasePayload & {
      eventType: "question_presented" | "question_selected";
      questionId: number;
      targetType: "question";
      targetId: number;
    })
  | (UserActionLogBasePayload & {
      eventType: "comment_draft_abandoned";
      draftDurationMs: number;
      abandonReason?: "cleared" | "inactive" | "unmounted";
    })
  | (UserActionLogBasePayload & {
      eventType: "comment_submit_context";
      commentId: number;
      source: CommentSubmitSource;
      textLength: number;
      draftDurationMs: number;
      targetType: "comment";
      targetId: number;
    })
  | (UserActionLogBasePayload & {
      eventType: "read_checkpoint";
      lastVisibleCommentId: number;
      visibleCount: number;
      unreadCount: number;
      targetType: "comment";
      targetId: number;
    })
  | (UserActionLogBasePayload & {
      eventType: "stamp_visibility_initialized" | "stamp_visibility_toggled";
      stampAnimationsEnabled: boolean;
    })
  | (UserActionLogBasePayload & AttentionEvent);

// --- 受動的注目シグナル（しおり=能動的注目に対し、無意識的注目を検出する） ---

export interface CommentAttentionItem {
  commentId: number;
  visibleMs: number;
  hoverMs: number;
  maxIntersectionRatio: number;
}

export type AttentionEvent =
  | {
      eventType: "comment_attention";
      metadata: { items: CommentAttentionItem[] };
    }
  | {
      eventType: "comment_clicked";
      targetType: "comment";
      targetId: number;
      metadata: { x: number; y: number; pointerType: string };
    }
  | {
      eventType: "comment_text_selected";
      targetType: "comment";
      targetId: number;
      metadata: { selectionLength: number; text: string };
    }
  | {
      eventType: "scroll_depth";
      metadata: { scrollY: number; reachRatio: number; dwellMs: number };
    }
  | {
      eventType: "page_exit";
      metadata: {
        reason: "beforeunload" | "hidden";
        lastVisibleCommentId: number | null;
      };
    }
  | {
      eventType: "poll_displayed";
      targetType: "poll";
      targetId: number;
      metadata: {
        pollId: number;
        runId: number;
        optionCount: number;
        visibilityState: "visible" | "hidden";
      };
    }
  | {
      eventType: "poll_timeout";
      targetType: "poll";
      targetId: number;
      metadata: { pollId: number; runId: number };
    };

export type UserActionLogEventPayload =
  | {
      eventType: "session_ready" | "template_modal_opened" | "comment_draft_started";
    }
  | {
      eventType: "page_visibility_changed" | "session_heartbeat";
      visibilityState: "visible" | "hidden";
    }
  | {
      eventType: "template_selected" | "template_registered" | "template_deleted";
      templateText: string;
    }
  | {
      eventType: "template_snapshot";
      templates: string[];
    }
  | {
      eventType: "question_presented" | "question_selected";
      questionId: number;
      targetType: "question";
      targetId: number;
    }
  | {
      eventType: "comment_draft_abandoned";
      draftDurationMs: number;
      abandonReason?: "cleared" | "inactive" | "unmounted";
    }
  | {
      eventType: "comment_submit_context";
      commentId: number;
      source: CommentSubmitSource;
      textLength: number;
      draftDurationMs: number;
      targetType: "comment";
      targetId: number;
    }
  | {
      eventType: "read_checkpoint";
      lastVisibleCommentId: number;
      visibleCount: number;
      unreadCount: number;
      targetType: "comment";
      targetId: number;
    }
  | {
      eventType: "stamp_visibility_initialized" | "stamp_visibility_toggled";
      stampAnimationsEnabled: boolean;
    }
  | AttentionEvent;

// --- WebSocket エンベロープ ---

export type WsEnvelope =
  | { type: "comment.created"; payload: CommentItem }
  | { type: "question.created"; payload: QuestionItem }
  | {
      type: "presence.updated";
      payload: { session: string; participants: ParticipantItem[] };
    }
  | {
      type: "comment.reactions.updated";
      payload: {
        session: string;
        commentId: number;
        reactions: ReactionSummary[];
      };
    }
  | { type: "poll.started"; payload: PollStartedPayload };

// --- エラーレスポンス ---

interface ErrorResponse {
  error: string;
}

// --- 型ガード ---

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || typeof value === "number";
}

function isCommentSource(value: unknown): value is CommentSource {
  return (
    value === "textbox" ||
    value === "template" ||
    value === "ai_question" ||
    value === "ai_question_edited" ||
    value === "stamp" ||
    value === "legacy_unknown"
  );
}

export function isErrorResponse(value: unknown): value is ErrorResponse {
  return isRecord(value) && typeof value.error === "string";
}

function isReactionSummary(value: unknown): value is ReactionSummary {
  return (
    isRecord(value) &&
    typeof value.reactionKey === "string" &&
    typeof value.count === "number" &&
    typeof value.reactedByCurrentUser === "boolean"
  );
}

export function isCommentItem(value: unknown): value is CommentItem {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.session === "string" &&
    typeof value.name === "string" &&
    typeof value.realName === "string" &&
    typeof value.text === "string" &&
    typeof value.time === "string" &&
    isNullableString(value.stamp) &&
    isNullableString(value.stampPath) &&
    isCommentSource(value.source) &&
    typeof value.createdAt === "string" &&
    // reactions は未定義（旧形式）・空配列・配列すべて許容
    (value.reactions === undefined ||
      value.reactions === null ||
      (Array.isArray(value.reactions) &&
        value.reactions.every(isReactionSummary)))
  );
}

export function isStampAsset(value: unknown): value is StampAsset {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.path === "string"
  );
}

export function isQuestionItem(value: unknown): value is QuestionItem {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.session === "string" &&
    typeof value.text === "string" &&
    typeof value.createdAt === "string"
  );
}

export function isParticipantItem(value: unknown): value is ParticipantItem {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.realName === "string" &&
    typeof value.connectionCount === "number"
  );
}

function isAuthenticatedUser(value: unknown): value is AuthenticatedUser {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.googleSub === "string" &&
    typeof value.email === "string" &&
    typeof value.name === "string" &&
    isNullableString(value.nickname)
  );
}

export function isMeResponse(value: unknown): value is MeResponse {
  return (
    isRecord(value) &&
    isAuthenticatedUser(value.user) &&
    typeof value.profileComplete === "boolean"
  );
}

export function isUserNoteResponse(value: unknown): value is UserNoteResponse {
  return (
    isRecord(value) &&
    typeof value.session === "string" &&
    typeof value.text === "string" &&
    (value.updatedAt === undefined ||
      value.updatedAt === null ||
      typeof value.updatedAt === "string")
  );
}

function isGeneratedQuestionStyle(
  value: unknown,
): value is GeneratedQuestionStyle {
  return value === "deep_dive" || value === "summary" || value === "participation";
}

function isUserGeneratedQuestionItem(
  value: unknown,
): value is UserGeneratedQuestionItem {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.session === "string" &&
    typeof value.generationId === "string" &&
    isGeneratedQuestionStyle(value.style) &&
    typeof value.text === "string" &&
    typeof value.selected === "boolean" &&
    isNullableNumber(value.selectedCommentId) &&
    typeof value.createdAt === "string"
  );
}

export function isGenerateQuestionsResponse(
  value: unknown,
): value is GenerateQuestionsResponse {
  return (
    isRecord(value) &&
    typeof value.generationId === "string" &&
    Array.isArray(value.questions) &&
    value.questions.every(isUserGeneratedQuestionItem)
  );
}

export function isReactionType(value: unknown): value is ReactionType {
  return (
    isRecord(value) &&
    typeof value.key === "string" &&
    typeof value.label === "string" &&
    typeof value.emoji === "string"
  );
}

export function isBootstrapResponse(
  value: unknown,
): value is BootstrapResponse {
  return (
    isRecord(value) &&
    typeof value.serverSessionId === "string" &&
    typeof value.session === "string" &&
    Array.isArray(value.messages) &&
    value.messages.every(isCommentItem) &&
    Array.isArray(value.stamps) &&
    value.stamps.every(isStampAsset) &&
    Array.isArray(value.questions) &&
    value.questions.every(isQuestionItem) &&
    Array.isArray(value.participants) &&
    value.participants.every(isParticipantItem) &&
    Array.isArray(value.reactionTypes) &&
    value.reactionTypes.every(isReactionType)
  );
}

export function isWsEnvelope(value: unknown): value is WsEnvelope {
  if (!isRecord(value)) return false;

  if (value.type === "comment.created") {
    return isCommentItem(value.payload);
  }
  if (value.type === "question.created") {
    return isQuestionItem(value.payload);
  }
  if (value.type === "presence.updated") {
    return (
      isRecord(value.payload) &&
      typeof (value.payload as Record<string, unknown>).session === "string" &&
      Array.isArray((value.payload as Record<string, unknown>).participants) &&
      (
        (value.payload as Record<string, unknown>).participants as unknown[]
      ).every(isParticipantItem)
    );
  }
  if (value.type === "comment.reactions.updated") {
    const p = value.payload as Record<string, unknown>;
    return (
      isRecord(p) &&
      typeof p.session === "string" &&
      typeof p.commentId === "number" &&
      Array.isArray(p.reactions) &&
      (p.reactions as unknown[]).every(isReactionSummary)
    );
  }
  if (value.type === "poll.started") {
    return isPollStartedPayload(value.payload);
  }

  return false;
}

export function isPollStartedPayload(
  value: unknown,
): value is PollStartedPayload {
  return (
    isRecord(value) &&
    typeof value.pollId === "number" &&
    typeof value.runId === "number" &&
    typeof value.session === "string" &&
    typeof value.question === "string" &&
    Array.isArray(value.options) &&
    value.options.every((option) => typeof option === "string") &&
    typeof value.durationSec === "number" &&
    typeof value.startedAt === "string"
  );
}

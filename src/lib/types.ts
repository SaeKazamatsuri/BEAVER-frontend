// --- コメント関連 ---

export type CommentSource =
  | "textbox"
  | "template"
  | "ai_question"
  | "ai_question_edited"
  | "stamp"
  | "sakura"
  | "legacy_unknown";

export type CommentSubmitSource = Exclude<CommentSource, "legacy_unknown" | "sakura">;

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

export interface PollItem {
  id: number;
  session: string;
  question: string;
  options: string[];
  durationSec: number;
  createdAt: string;
}

export interface CreatePollPayload {
  session: string;
  question: string;
  options: string[];
  durationSec: number;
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

export interface PollAnswerDetail {
  name: string;
  realName: string;
  optionIndex: number;
  responseMs: number;
  clientElapsedMs: number | null;
  createdAt: string;
}

export interface PollResults {
  pollId: number;
  runId: number;
  question: string;
  options: string[];
  durationSec: number;
  startedAt: string;
  deliveredCount: number;
  answerCount: number;
  answerRate: number;
  averageResponseMs: number | null;
  optionCounts: number[];
  answers: PollAnswerDetail[];
}

export type PollResultsDisplayTarget = "frontend" | "client" | "both" | "none";

export interface PollResultsDisplayPayload {
  session: string;
  target: PollResultsDisplayTarget;
  results: PollResults;
}

export interface PollResultsHiddenPayload {
  session: string;
  pollId: number | null;
  runId: number | null;
  target: PollResultsDisplayTarget;
}

export type PollResultsDisplayResponse =
  | { state: "displayed"; payload: PollResultsDisplayPayload }
  | { state: "hidden"; payload: PollResultsHiddenPayload };

// --- 参加者 ---

export interface ParticipantItem {
  name: string;
  realName: string;
  connectionCount: number;
}

export interface UserNoteResponse {
  session: string;
  text: string;
  updatedAt: string | null;
}

export interface SaveNotePayload {
  session: string;
  text: string;
  name: string;
  realName: string;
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

export interface ExtractTopicsResponse {
  generationId: string;
  topics: string[];
}

export interface SelectQuestionPayload {
  session: string;
  questionId: number;
  text: string;
  name: string;
  realName: string;
}

export interface RateQuestionsPayload {
  session: string;
  generationId: string;
  skipped: boolean;
  ratings: Array<{
    questionId: number;
    rating: number;
  }>;
  name: string;
  realName: string;
}

export type UserQuestionInteractionAction =
  | "no_suitable_question"
  | "question_cancelled";

export interface LogUserQuestionInteractionPayload {
  session: string;
  generationId: string;
  questionId: number | null;
  action: UserQuestionInteractionAction;
  name: string;
  realName: string;
}

// --- リアクション種別 ---

export interface ReactionType {
  key: string;
  label: string;
  emoji: string;
}

export type ReactionMode = "single_thumb" | "five_buttons";

export interface ReactionModePayload {
  session: string;
  mode: ReactionMode;
  reactionTypes: ReactionType[];
}

export interface SetReactionModePayload {
  session: string;
  mode: ReactionMode;
  operatorName: string;
}

export interface GenerateSakuraNamesPayload {
  session: string;
  participantNames: string[];
}

export interface GenerateSakuraNamesResponse {
  candidates: string[];
}

export interface CreateSakuraCommentPayload {
  session: string;
  displayName: string;
  text: string;
  operatorName: string;
}

export interface BehaviorEventItem {
  id: number;
  session: string;
  actorType: string;
  actorName: string;
  actorRealName: string;
  eventType: string;
  targetType: string | null;
  targetId: number | null;
  occurredAt: string;
  receivedAt: string;
  payload: Record<string, unknown>;
}

// --- Bootstrap レスポンス ---

export interface BootstrapResponse {
  serverSessionId: string;
  session: string;
  messages: CommentItem[];
  stamps: StampAsset[];
  questions: QuestionItem[];
  participants: ParticipantItem[];
  reactionMode: ReactionMode;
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
      eventType: "reaction_button_hovered" | "reaction_button_clicked";
      targetType: "comment";
      targetId: number;
      metadata: { reactionKey: string; reactionLabel: string };
    }
  | {
      eventType: "message_card_hovered";
      targetType: "comment";
      targetId: number;
      metadata: { pointerType: string; x: number; y: number };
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
      eventType: "client_environment_snapshot";
      metadata: Record<string, unknown>;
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
    }
  | {
      eventType: "poll_results_displayed";
      targetType: "poll";
      targetId: number;
      metadata: { pollId: number; runId: number; answerCount: number };
    }
  | {
      eventType: "poll_results_closed";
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
  | { type: "reaction.mode.updated"; payload: ReactionModePayload }
  | {
      type: "behavior.event.created";
      payload: { session: string; event: Record<string, unknown> };
    }
  | { type: "poll.started"; payload: PollStartedPayload }
  | { type: "poll.results.displayed"; payload: PollResultsDisplayPayload }
  | { type: "poll.results.hidden"; payload: PollResultsHiddenPayload };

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
    value === "sakura" ||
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

export function isExtractTopicsResponse(
  value: unknown,
): value is ExtractTopicsResponse {
  return (
    isRecord(value) &&
    typeof value.generationId === "string" &&
    Array.isArray(value.topics) &&
    value.topics.every((topic) => typeof topic === "string")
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

export function isReactionMode(value: unknown): value is ReactionMode {
  return value === "single_thumb" || value === "five_buttons";
}

export function isReactionModePayload(value: unknown): value is ReactionModePayload {
  return (
    isRecord(value) &&
    typeof value.session === "string" &&
    isReactionMode(value.mode) &&
    Array.isArray(value.reactionTypes) &&
    value.reactionTypes.every(isReactionType)
  );
}

export function isPollItem(value: unknown): value is PollItem {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.session === "string" &&
    typeof value.question === "string" &&
    Array.isArray(value.options) &&
    value.options.every((option) => typeof option === "string") &&
    typeof value.durationSec === "number" &&
    typeof value.createdAt === "string"
  );
}

export function isGenerateSakuraNamesResponse(
  value: unknown,
): value is GenerateSakuraNamesResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.candidates) &&
    value.candidates.every((candidate) => typeof candidate === "string")
  );
}

export function isBehaviorEventItem(value: unknown): value is BehaviorEventItem {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.session === "string" &&
    typeof value.actorType === "string" &&
    typeof value.actorName === "string" &&
    typeof value.actorRealName === "string" &&
    typeof value.eventType === "string" &&
    isNullableString(value.targetType) &&
    isNullableNumber(value.targetId) &&
    typeof value.occurredAt === "string" &&
    typeof value.receivedAt === "string" &&
    isRecord(value.payload)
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
    isReactionMode(value.reactionMode) &&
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
  if (value.type === "reaction.mode.updated") {
    return isReactionModePayload(value.payload);
  }
  if (value.type === "behavior.event.created") {
    return (
      isRecord(value.payload) &&
      typeof value.payload.session === "string" &&
      isRecord(value.payload.event)
    );
  }
  if (value.type === "poll.started") {
    return isPollStartedPayload(value.payload);
  }
  if (value.type === "poll.results.displayed") {
    return isPollResultsDisplayPayload(value.payload);
  }
  if (value.type === "poll.results.hidden") {
    return isPollResultsHiddenPayload(value.payload);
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

function isPollResultsDisplayTarget(
  value: unknown,
): value is PollResultsDisplayTarget {
  return (
    value === "frontend" ||
    value === "client" ||
    value === "both" ||
    value === "none"
  );
}

function isPollAnswerDetail(value: unknown): value is PollAnswerDetail {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.realName === "string" &&
    typeof value.optionIndex === "number" &&
    typeof value.responseMs === "number" &&
    isNullableNumber(value.clientElapsedMs) &&
    typeof value.createdAt === "string"
  );
}

export function isPollResults(value: unknown): value is PollResults {
  return (
    isRecord(value) &&
    typeof value.pollId === "number" &&
    typeof value.runId === "number" &&
    typeof value.question === "string" &&
    Array.isArray(value.options) &&
    value.options.every((option) => typeof option === "string") &&
    typeof value.durationSec === "number" &&
    typeof value.startedAt === "string" &&
    typeof value.deliveredCount === "number" &&
    typeof value.answerCount === "number" &&
    typeof value.answerRate === "number" &&
    isNullableNumber(value.averageResponseMs) &&
    Array.isArray(value.optionCounts) &&
    value.optionCounts.every((count) => typeof count === "number") &&
    Array.isArray(value.answers) &&
    value.answers.every(isPollAnswerDetail)
  );
}

export function isPollResultsDisplayPayload(
  value: unknown,
): value is PollResultsDisplayPayload {
  return (
    isRecord(value) &&
    typeof value.session === "string" &&
    isPollResultsDisplayTarget(value.target) &&
    isPollResults(value.results)
  );
}

export function isPollResultsHiddenPayload(
  value: unknown,
): value is PollResultsHiddenPayload {
  return (
    isRecord(value) &&
    typeof value.session === "string" &&
    isNullableNumber(value.pollId) &&
    isNullableNumber(value.runId) &&
    isPollResultsDisplayTarget(value.target)
  );
}

export function isPollResultsDisplayResponse(
  value: unknown,
): value is PollResultsDisplayResponse {
  if (!isRecord(value) || typeof value.state !== "string") return false;
  if (value.state === "displayed") {
    return isPollResultsDisplayPayload(value.payload);
  }
  if (value.state === "hidden") {
    return isPollResultsHiddenPayload(value.payload);
  }
  return false;
}

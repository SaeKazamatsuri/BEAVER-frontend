import type {
  BehaviorEventItem,
  BootstrapResponse,
  CommentItem,
  CreateCommentPayload,
  CreatePollPayload,
  CreateSakuraCommentPayload,
  ExtractTopicsResponse,
  GenerateSakuraNamesPayload,
  GenerateSakuraNamesResponse,
  GenerateQuestionsResponse,
  LogUserQuestionInteractionPayload,
  PollItem,
  PollResults,
  PollResultsDisplayResponse,
  PollResultsDisplayTarget,
  RateQuestionsPayload,
  ReactionModePayload,
  SaveNotePayload,
  SelectQuestionPayload,
  SetReactionModePayload,
  SubmitPollAnswerPayload,
  UserActionLogPayload,
  UserNoteResponse,
} from "./types";
import {
  isBootstrapResponse,
  isBehaviorEventItem,
  isCommentItem,
  isErrorResponse,
  isExtractTopicsResponse,
  isGenerateSakuraNamesResponse,
  isGenerateQuestionsResponse,
  isPollItem,
  isPollResults,
  isPollResultsDisplayResponse,
  isReactionModePayload,
  isUserNoteResponse,
} from "./types";

const DEFAULT_API_BASE_URL = import.meta.env.DEV
  ? ""
  : "https://api.beaver.works";
const DEFAULT_WS_BASE_URL = import.meta.env.DEV
  ? `ws://${window.location.host}/ws`
  : "wss://api.beaver.works/ws";

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

const API_BASE_URL = trimTrailingSlash(
  import.meta.env.VITE_API_BASE_URL ?? DEFAULT_API_BASE_URL,
);
const WS_BASE_URL = import.meta.env.VITE_WS_BASE_URL ?? DEFAULT_WS_BASE_URL;

function buildApiUrl(path: string): URL {
  return new URL(path, `${API_BASE_URL}/`);
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const data: unknown = await response.json();
    if (isErrorResponse(data)) return data.error;
  } catch {
    return `${response.status} ${response.statusText}`;
  }
  return `${response.status} ${response.statusText}`;
}

export function resolveApiUrl(path: string): string {
  return buildApiUrl(path).toString();
}

export function buildWsUrl(
  session: string,
  name: string,
  realName: string,
  connectionId?: string,
  clientSessionId?: string,
): string {
  const url = new URL(WS_BASE_URL);
  url.searchParams.set("session", session);
  url.searchParams.set("name", name);
  url.searchParams.set("realName", realName);
  if (connectionId) url.searchParams.set("connectionId", connectionId);
  if (clientSessionId) url.searchParams.set("clientSessionId", clientSessionId);
  return url.toString();
}

export function buildClientWsUrl(
  session: string,
  name: string,
  realName: string,
  connectionId?: string,
  clientSessionId?: string,
): string {
  const url = new URL(WS_BASE_URL.replace(/\/ws$/, "/client/ws"));
  url.searchParams.set("session", session);
  url.searchParams.set("name", name);
  url.searchParams.set("realName", realName);
  if (connectionId) url.searchParams.set("connectionId", connectionId);
  if (clientSessionId) url.searchParams.set("clientSessionId", clientSessionId);
  return url.toString();
}

export async function fetchBootstrap(
  rawSession: string,
  name: string,
  realName: string,
  clientSessionId: string,
): Promise<BootstrapResponse> {
  const url = buildApiUrl("/api/bootstrap");
  if (rawSession.trim().length > 0) url.searchParams.set("session", rawSession);
  url.searchParams.set("name", name);
  url.searchParams.set("realName", realName);
  if (clientSessionId.trim().length > 0) {
    url.searchParams.set("clientSessionId", clientSessionId);
  }

  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isBootstrapResponse(data)) throw new Error("Invalid bootstrap response");
  return data;
}

export async function fetchClientBootstrap(
  rawSession: string,
  name: string,
  realName: string,
  clientSessionId: string,
): Promise<BootstrapResponse> {
  const url = buildApiUrl("/api/client/bootstrap");
  if (rawSession.trim().length > 0) url.searchParams.set("session", rawSession);
  url.searchParams.set("name", name);
  url.searchParams.set("realName", realName);
  if (clientSessionId.trim().length > 0) {
    url.searchParams.set("clientSessionId", clientSessionId);
  }

  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isBootstrapResponse(data)) throw new Error("Invalid bootstrap response");
  return data;
}

export async function postComment(
  payload: CreateCommentPayload,
): Promise<CommentItem> {
  const response = await fetch(buildApiUrl("/api/comments"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isCommentItem(data)) throw new Error("Invalid comment response");
  return data;
}

export async function postUserActionLog(
  payload: UserActionLogPayload,
): Promise<void> {
  const response = await fetch(buildApiUrl("/api/user-action-logs"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
}

// ページ離脱時など、unload 中でも送り切れるよう keepalive で送る。
// （認証必須エンドポイントなので credentials を含める）
export function postUserActionLogKeepalive(payload: UserActionLogPayload): void {
  void fetch(buildApiUrl("/api/user-action-logs"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => undefined);
}

export async function postClientUserActionLog(
  payload: UserActionLogPayload,
): Promise<void> {
  const response = await fetch(buildApiUrl("/api/client/user-action-logs"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
}

// アンケート回答を送信する（認証必須）。クリック直後に即送信する想定。
export async function postPollAnswer(
  payload: SubmitPollAnswerPayload,
): Promise<void> {
  const response = await fetch(buildApiUrl("/api/polls/answer"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
}

export async function toggleReaction(payload: {
  session: string;
  commentId: number;
  reactionKey: string;
  name: string;
  realName: string;
}): Promise<unknown> {
  const response = await fetch(buildApiUrl("/api/comment-reactions/toggle"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  return response.json();
}

export interface DisconnectPresencePayload {
  session: string;
  connectionId: string;
  // バックエンドの DisconnectPresenceRequest は name/realName 必須。
  // 欠けると本文のデシリアライズに失敗し、切断通知が無視される。
  name: string;
  realName: string;
}

export function disconnectPresence(payload: DisconnectPresencePayload): void {
  const url = resolveApiUrl("/api/presence/disconnect");
  const body = JSON.stringify(payload);

  void fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => undefined);
}

export async function fetchUserNote(
  session: string,
  name: string,
  realName: string,
): Promise<UserNoteResponse> {
  const url = buildApiUrl("/api/user-note");
  url.searchParams.set("session", session);
  // GET /api/user-note は identity 必須（メモは real_name で出し分け）。
  // 未送信だとサーバが 400 を返し、noteLoaded が立たず自動保存が一切走らない。
  url.searchParams.set("name", name);
  url.searchParams.set("realName", realName);
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isUserNoteResponse(data)) throw new Error("Invalid note response");
  return data;
}

export async function saveUserNote(
  payload: SaveNotePayload,
): Promise<UserNoteResponse> {
  const response = await fetch(buildApiUrl("/api/user-note"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isUserNoteResponse(data)) throw new Error("Invalid note response");
  return data;
}

export async function extractTopics(
  session: string,
  name: string,
  realName: string,
): Promise<ExtractTopicsResponse> {
  const response = await fetch(buildApiUrl("/api/user-questions/topics"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session, name, realName }),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isExtractTopicsResponse(data)) {
    throw new Error("Invalid topic extraction response");
  }
  return data;
}

export async function generateQuestions(
  session: string,
  name: string,
  realName: string,
  topic?: string,
  generationId?: string,
): Promise<GenerateQuestionsResponse> {
  const response = await fetch(buildApiUrl("/api/user-questions/generate"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session, name, realName, topic, generationId }),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isGenerateQuestionsResponse(data)) {
    throw new Error("Invalid question generation response");
  }
  return data;
}

export async function selectQuestion(
  payload: SelectQuestionPayload,
): Promise<CommentItem> {
  const response = await fetch(buildApiUrl("/api/user-questions/select"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isCommentItem(data)) throw new Error("Invalid selected question response");
  return data;
}

export async function logUserQuestionInteraction(
  payload: LogUserQuestionInteractionPayload,
): Promise<void> {
  const response = await fetch(
    buildApiUrl("/api/user-questions/interaction-logs"),
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw new Error(await parseErrorMessage(response));
}

export async function rateQuestions(
  payload: RateQuestionsPayload,
): Promise<void> {
  const response = await fetch(buildApiUrl("/api/user-questions/ratings"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
}

export async function fetchReactionMode(
  session: string,
): Promise<ReactionModePayload> {
  const url = buildApiUrl("/api/reaction-mode");
  if (session.trim().length > 0) url.searchParams.set("session", session);
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isReactionModePayload(data)) {
    throw new Error("Invalid reaction mode response");
  }
  return data;
}

export async function setReactionMode(
  payload: SetReactionModePayload,
): Promise<ReactionModePayload> {
  const response = await fetch(buildApiUrl("/api/client/reaction-mode"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isReactionModePayload(data)) {
    throw new Error("Invalid reaction mode response");
  }
  return data;
}

export async function fetchPolls(session: string): Promise<PollItem[]> {
  const url = buildApiUrl("/api/client/polls");
  if (session.trim().length > 0) url.searchParams.set("session", session);
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!Array.isArray(data) || !data.every(isPollItem)) {
    throw new Error("Invalid polls response");
  }
  return data;
}

export async function createPoll(payload: CreatePollPayload): Promise<PollItem> {
  const response = await fetch(buildApiUrl("/api/client/polls"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isPollItem(data)) throw new Error("Invalid poll response");
  return data;
}

export async function startPoll(
  session: string,
  pollId: number,
): Promise<void> {
  const response = await fetch(buildApiUrl("/api/client/polls/start"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session, pollId }),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
}

export async function fetchPollResults(
  session: string,
  pollId: number,
  runId?: number,
): Promise<PollResults> {
  const url = buildApiUrl("/api/client/poll-results");
  url.searchParams.set("session", session);
  url.searchParams.set("pollId", String(pollId));
  if (runId !== undefined) url.searchParams.set("runId", String(runId));
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isPollResults(data)) throw new Error("Invalid poll results response");
  return data;
}

export async function setPollResultsDisplay(payload: {
  session: string;
  pollId: number;
  target: PollResultsDisplayTarget;
  runId?: number;
}): Promise<PollResultsDisplayResponse> {
  const response = await fetch(buildApiUrl("/api/client/poll-results/display"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isPollResultsDisplayResponse(data)) {
    throw new Error("Invalid poll display response");
  }
  return data;
}

export async function generateSakuraNames(
  payload: GenerateSakuraNamesPayload,
): Promise<GenerateSakuraNamesResponse> {
  const response = await fetch(buildApiUrl("/api/client/sakura-names/generate"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isGenerateSakuraNamesResponse(data)) {
    throw new Error("Invalid sakura names response");
  }
  return data;
}

export async function postSakuraComment(
  payload: CreateSakuraCommentPayload,
): Promise<CommentItem> {
  const response = await fetch(buildApiUrl("/api/client/sakura-comments"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isCommentItem(data)) throw new Error("Invalid sakura comment response");
  return data;
}

export async function fetchBehaviorEvents(params: {
  session: string;
  limit: number;
  eventType: string;
  actorRealName: string;
}): Promise<BehaviorEventItem[]> {
  const url = buildApiUrl("/api/client/behavior-events");
  url.searchParams.set("session", params.session);
  url.searchParams.set("limit", String(params.limit));
  if (params.eventType.trim().length > 0) {
    url.searchParams.set("eventType", params.eventType.trim());
  }
  if (params.actorRealName.trim().length > 0) {
    url.searchParams.set("actorRealName", params.actorRealName.trim());
  }
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!Array.isArray(data) || !data.every(isBehaviorEventItem)) {
    throw new Error("Invalid behavior events response");
  }
  return data;
}

import type {
  BootstrapResponse,
  CommentItem,
  CreateCommentPayload,
  GenerateQuestionsResponse,
  LogUserQuestionInteractionPayload,
  MeResponse,
  RateQuestionsPayload,
  SaveNotePayload,
  SelectQuestionPayload,
  SubmitPollAnswerPayload,
  UserActionLogPayload,
  UserNoteResponse,
} from "./types";
import {
  isBootstrapResponse,
  isCommentItem,
  isErrorResponse,
  isGenerateQuestionsResponse,
  isMeResponse,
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
  connectionId?: string,
  clientSessionId?: string,
): string {
  const url = new URL(WS_BASE_URL);
  url.searchParams.set("session", session);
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

export function buildGoogleLoginUrl(returnTo: string): string {
  const url = buildApiUrl("/auth/google/start");
  url.searchParams.set("returnTo", returnTo);
  return url.toString();
}

export async function fetchMe(): Promise<MeResponse> {
  const response = await fetch(buildApiUrl("/api/me"), {
    credentials: "include",
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isMeResponse(data)) throw new Error("Invalid me response");
  return data;
}

export async function updateProfile(nickname: string): Promise<MeResponse> {
  const response = await fetch(buildApiUrl("/api/profile"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nickname }),
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data: unknown = await response.json();
  if (!isMeResponse(data)) throw new Error("Invalid profile response");
  return data;
}

export async function fetchBootstrap(
  rawSession: string,
  clientSessionId: string,
): Promise<BootstrapResponse> {
  const url = buildApiUrl("/api/bootstrap");
  if (rawSession.trim().length > 0) url.searchParams.set("session", rawSession);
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

export async function fetchUserNote(session: string): Promise<UserNoteResponse> {
  const url = buildApiUrl("/api/user-note");
  url.searchParams.set("session", session);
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

export async function generateQuestions(
  session: string,
): Promise<GenerateQuestionsResponse> {
  const response = await fetch(buildApiUrl("/api/user-questions/generate"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session }),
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

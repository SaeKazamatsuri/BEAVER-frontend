import type {
  BootstrapResponse,
  CommentItem,
  CreateCommentPayload,
  UserActionLogPayload,
} from "./types";
import { isBootstrapResponse, isCommentItem, isErrorResponse } from "./types";

// 本番: 絶対URL、開発: 空文字（Viteプロキシ経由の相対パスを使用）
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
    if (isErrorResponse(data)) {
      return data.error;
    }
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
  name?: string,
  realName?: string,
  connectionId?: string,
  clientSessionId?: string,
): string {
  const url = new URL(WS_BASE_URL);
  url.searchParams.set("session", session);
  if (name) url.searchParams.set("name", name);
  if (realName) url.searchParams.set("realName", realName);
  if (connectionId) url.searchParams.set("connectionId", connectionId);
  if (clientSessionId) url.searchParams.set("clientSessionId", clientSessionId);
  return url.toString();
}

// Bootstrap API: コメント・スタンプ・質問・参加者を一括取得
export async function fetchBootstrap(
  rawSession: string,
  clientSessionId: string,
  name?: string,
  realName?: string,
): Promise<BootstrapResponse> {
  const url = buildApiUrl("/api/bootstrap");
  if (rawSession.trim().length > 0) {
    url.searchParams.set("session", rawSession);
  }
  if (clientSessionId.trim().length > 0) {
    url.searchParams.set("clientSessionId", clientSessionId);
  }
  if (name) url.searchParams.set("name", name);
  if (realName) url.searchParams.set("realName", realName);

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data: unknown = await response.json();
  if (!isBootstrapResponse(data)) {
    throw new Error("Invalid bootstrap response");
  }

  return data;
}

// コメント投稿 API
export async function postComment(
  payload: CreateCommentPayload,
): Promise<CommentItem> {
  const response = await fetch(buildApiUrl("/api/comments"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data: unknown = await response.json();
  if (!isCommentItem(data)) {
    throw new Error("Invalid comment response");
  }

  return data;
}

export async function postUserActionLog(
  payload: UserActionLogPayload,
): Promise<void> {
  const response = await fetch(buildApiUrl("/api/user-action-logs"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
}

// リアクショントグル API
export async function toggleReaction(payload: {
  session: string;
  commentId: number;
  reactionKey: string;
  name: string;
  realName: string;
}): Promise<unknown> {
  const response = await fetch(buildApiUrl("/api/comment-reactions/toggle"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

export interface DisconnectPresencePayload {
  session: string;
  name: string;
  realName: string;
  connectionId: string;
}

export function disconnectPresence(payload: DisconnectPresencePayload): void {
  const url = resolveApiUrl("/api/presence/disconnect");
  const body = JSON.stringify(payload);

  if (typeof navigator.sendBeacon === "function") {
    const beaconBody = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon(url, beaconBody)) {
      return;
    }
  }

  void fetch(buildApiUrl("/api/presence/disconnect"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body,
    keepalive: true,
  }).catch(() => undefined);
}

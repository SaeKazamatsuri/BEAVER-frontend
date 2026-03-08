export interface CommentItem {
  id: number;
  session: string;
  name: string;
  realName: string;
  text: string;
  time: string;
  stamp: string | null;
  stampPath: string | null;
  createdAt: string;
}

export interface StampAsset {
  name: string;
  path: string;
}

export interface BootstrapResponse {
  serverSessionId: string;
  session: string;
  messages: CommentItem[];
  stamps: StampAsset[];
}

export interface CreateCommentPayload {
  session: string;
  name: string;
  realName: string;
  text: string;
  stamp: string | null;
}

export interface WsEnvelope {
  type: "comment.created";
  payload: CommentItem;
}

interface ErrorResponse {
  error: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

export function isErrorResponse(value: unknown): value is ErrorResponse {
  return isRecord(value) && typeof value.error === "string";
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
    typeof value.createdAt === "string"
  );
}

export function isStampAsset(value: unknown): value is StampAsset {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.path === "string"
  );
}

export function isBootstrapResponse(value: unknown): value is BootstrapResponse {
  return (
    isRecord(value) &&
    typeof value.serverSessionId === "string" &&
    typeof value.session === "string" &&
    Array.isArray(value.messages) &&
    value.messages.every(isCommentItem) &&
    Array.isArray(value.stamps) &&
    value.stamps.every(isStampAsset)
  );
}

export function isWsEnvelope(value: unknown): value is WsEnvelope {
  return (
    isRecord(value) &&
    value.type === "comment.created" &&
    isCommentItem(value.payload)
  );
}

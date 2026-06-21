interface AssetBinding {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  ASSETS: AssetBinding;
}

// Cloudflare は受信リクエストに cf プロパティを付与する（標準 Request 型には無い）。
// 国判定に使うため、利用する country だけを最小限で型付けする。
interface CfProperties {
  country?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    // dev.beaver.works は検証用のため、海外環境からの /admin 確認も許可する。
    // 本番配信は Google ログイン廃止の代替として日本国内アクセスに限定する。
    const isDevHost = url.hostname === "dev.beaver.works";
    const country = (request as Request & { cf?: CfProperties }).cf?.country;
    if (!isDevHost && country !== "JP") {
      return new Response("Forbidden", {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    if (request.method === "GET" && url.pathname === "/admin") {
      return env.ASSETS.fetch(new Request(new URL("/", request.url), request));
    }

    return env.ASSETS.fetch(request);
  },
};

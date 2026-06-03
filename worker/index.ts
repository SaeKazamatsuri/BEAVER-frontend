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
    // Google ログイン廃止の代替として、配信を日本国内からのアクセスに限定する。
    const country = (request as Request & { cf?: CfProperties }).cf?.country;
    if (country !== "JP") {
      return new Response("Forbidden", {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    return env.ASSETS.fetch(request);
  },
};

import { z } from "zod";
export const defaultPrompt = `你是我的私人日记编辑助手。请将我提供的文字或手写日记整理成简洁的 Markdown 日记。

整理要求：
1. 删除口头禅、重复表达和无意义的语句。
2. 保留事实、情绪、个人观点和有价值的生活细节。
3. 使用第一人称，保留我的个人表达风格。
4. 不要美化生活，不要强行积极，不要添加原文没有的信息。
5. 无法识别的文字标记为「待确认」。
6. 通常控制在100～300字，重要事件和深度思考不限制字数。
7. 自动提取2～5个相关标签。

输出结构：
- 日期
- 今日纪事
- 今日感受
- 今日思考
- 值得记住的瞬间
- 标签

没有相关内容的栏目直接省略，不需要额外解释。`;
export const loopback = "http://127.0.0.1:11434/v1";
export function endpoint(base: string, remote = false) {
  let url;
  try {
    url = new URL(base);
  } catch {
    throw Error("请填写完整的 API Base URL。");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !["http:", "https:"].includes(url.protocol) ||
    (!local && (!remote || url.protocol !== "https:")) ||
    (!remote && url.pathname.replace(/\/$/, "") !== "/v1")
  )
    throw Error(
      "本机请填写回环地址及 /v1，外部接口需启用 HTTPS。地址不得包含凭据、查询或片段。",
    );
  return url.origin + url.pathname.replace(/\/+$/, "") + "/chat/completions";
}
export type Config = {
  base: string;
  model: string;
  prompt: string;
  remote: boolean;
  key: string;
};
export async function request(
  config: Config,
  signal: AbortSignal,
  input?: { day: string; entries: string[] },
) {
  const { base, model, prompt, remote, key } = config;
  if (!model.trim() || !prompt.trim() || (input && !input.entries.length))
    throw Error("请填写模型、提示词并保存原文。");
  const reply = await fetch(endpoint(base, remote), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: "Bearer " + key } : {}),
    },
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal,
    body: JSON.stringify({
      model: model.trim(),
      messages: input
        ? [
            { role: "system", content: prompt },
            {
              role: "user",
              content: JSON.stringify({
                日期: input.day,
                日记原文: input.entries,
              }),
            },
          ]
        : [{ role: "user", content: "请只回复 OK" }],
      max_tokens: input ? 3000 : 32,
    }),
  });
  if (!reply.ok)
    throw Error(
      "HTTP " +
        reply.status +
        ([401, 403].includes(reply.status)
          ? "，请检查 API Key 和权限。"
          : reply.status === 429
            ? "，请求过多，请稍后再试。"
            : "，请检查模型名称和接口地址。"),
    );
  const response = z
    .object({
      choices: z
        .array(
          z.object({
            message: z.object({ content: z.string().trim().min(1) }),
          }),
        )
        .min(1),
    })
    .safeParse(await reply.json().catch(() => null));
  if (!response.success || signal.aborted)
    throw Error("未收到有效的模型回复。");
  return response.data.choices[0]!.message.content;
}
export function failure(error: unknown, signal: AbortSignal) {
  if (signal.aborted)
    return signal.reason === "timeout" ? "请求超时，请重试。" : "已取消";
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : "连接失败，请检查服务是否启动、网络和跨域许可。";
}

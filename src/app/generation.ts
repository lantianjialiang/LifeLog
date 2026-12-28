import { endpoint, failure, request, type Config } from "../infra/ai/local";
import { t } from "./language";
import { alternateModel } from "./Model";

export function createGeneration(defaultModel: Config, timeout: number) {
  const alternate = alternateModel(defaultModel);
  let selected = defaultModel;
  const generate: typeof request = async (config, signal, input) => {
    async function attempt(model: Config) {
      signal.throwIfAborted();
      const deadline = new AbortController();
      const cancel = () => deadline.abort(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      const timer = setTimeout(() => deadline.abort("timeout"), timeout);
      try {
        return await request(
          { ...config, base: model.base, model: model.model, key: model.key },
          deadline.signal,
          input,
        );
      } catch (error) {
        signal.throwIfAborted();
        if (deadline.signal.aborted)
          throw Error(failure(error, deadline.signal));
        throw error;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
      }
    }

    try {
      return await attempt(selected);
    } catch (error) {
      if (signal.aborted || selected === alternate) throw error;
      if (!alternate)
        throw Error(
          failure(error, signal) +
            t(
              " 可在「我 → AI 模型」配置备用模型。",
              " You can set up an alternate model in Me → AI model.",
            ),
        );
      const destination =
        alternate.model + " (" + endpoint(alternate.base) + ")";
      if (
        !confirm(
          failure(error, signal) +
            "\n\n" +
            t(
              `改用 ${destination} 重试？本次生成所需的材料将发送给该服务。`,
              `Retry with ${destination}? The material for this generation will be sent to that service.`,
            ),
        )
      )
        throw error;
      selected = alternate;
      return attempt(selected);
    }
  };
  return { generate, usedAlternate: () => selected !== defaultModel };
}

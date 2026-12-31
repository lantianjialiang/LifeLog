import { Component, type ErrorInfo, type ReactNode } from "react";
import { Recover } from "./Recover";
import { t } from "./language";

type State = { error: Error | null };

/** 任何渲染错误都变成可操作的提示页，而不是一片空白。 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("LifeLog 渲染失败", error, info.componentStack);
  }
  render() {
    const error = this.state.error;
    if (!error) return this.props.children;
    return (
      <Recover
        title={t("应用出错了", "Something went wrong")}
        detail={error.message}
        error={error}
      />
    );
  }
}

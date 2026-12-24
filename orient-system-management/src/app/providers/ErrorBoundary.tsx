import { Component, type ReactNode } from "react";
import { copy } from "../copy";
import { Failure } from "../layouts/PublicLayout";

export class ErrorBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <Failure
          message={copy.unexpected}
          retry={() => this.setState({ failed: false })}
        />
      );
    }
    return this.props.children;
  }
}

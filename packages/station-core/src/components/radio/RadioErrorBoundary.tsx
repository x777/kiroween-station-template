"use client";
import { Component, type ReactNode } from "react";
import { HauntedNotice } from "./HauntedNotice";

interface Props {
  children: ReactNode;
  /** Remounts the radio (new session). */
  onRetune: () => void;
}

/** Renders the `unknown` Haunted_Message with Retune instead of a blank page (Req 7.9). */
export class RadioErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  private retune = () => {
    this.setState({ failed: false });
    this.props.onRetune();
  };

  render() {
    if (this.state.failed) {
      return (
        <div className="radio-fault">
          <HauntedNotice code="unknown" onRetune={this.retune} />
        </div>
      );
    }
    return this.props.children;
  }
}

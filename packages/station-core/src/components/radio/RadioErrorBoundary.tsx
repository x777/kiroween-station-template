"use client";
import { Component, type ReactNode } from "react";
import type { NoticeTexts } from "../../lib/radio/notices";
import { HauntedNotice } from "./HauntedNotice";

interface Props {
  children: ReactNode;
  /** The station's notice words, skin.copy.notices. */
  notices: NoticeTexts;
  /** Remounts the radio (new session). */
  onRetune: () => void;
}

/** Renders the `unknown` notice with Retune instead of a blank page (Req 7.9). */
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
          <HauntedNotice code="unknown" notices={this.props.notices} onRetune={this.retune} />
        </div>
      );
    }
    return this.props.children;
  }
}

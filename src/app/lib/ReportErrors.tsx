import { Component, type ReactNode } from 'react';

import { recordError } from './errorLog';

type Props = { where: string; children: ReactNode };
type State = { error: unknown; failed: boolean };

/** Notes a render error for "Copy diagnostics", then passes it on to the ErrorBoundary outside. */
export class ReportErrors extends Component<Props, State> {
  override state: State = { error: null, failed: false };

  static getDerivedStateFromError(error: unknown): State {
    return { error, failed: true };
  }

  override componentDidCatch(error: unknown): void {
    recordError(error, this.props.where);
  }

  override render(): ReactNode {
    if (this.state.failed) throw this.state.error;
    return this.props.children;
  }
}

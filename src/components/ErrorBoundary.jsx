import { Component } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    if (typeof this.props.onError === "function") {
      this.props.onError(error, errorInfo);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (typeof this.props.onReset === "function") {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      const title = this.props.title || "Something went wrong";
      const message =
        this.state.error?.message ||
        "An unexpected runtime error occurred while rendering this section.";

      return (
        <div className="error-panel" role="alert">
          <div className="error-panel-icon">
            <AlertCircle size={24} />
          </div>
          <h2>{title}</h2>
          <p className="error-panel-message">{message}</p>
          <div className="error-panel-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={this.handleReset}
            >
              <RefreshCw size={15} />
              Try again
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

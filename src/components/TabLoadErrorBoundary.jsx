import React from "react";

/** Catches a failed lazy tab chunk so one broken screen does not take the whole app down. */
export default class TabLoadErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("[S4] tab load failed", error, info);
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    const bn = this.props.lang === "bn";
    return (
      <div className="si-empty" style={{ padding: "24px 16px", textAlign: "center" }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>
          {bn ? "এই স্ক্রিন খোলা যায়নি" : "Could not open this screen"}
        </div>
        <div className="si-muted" style={{ marginBottom: 12 }}>
          {bn ? "রিলোড করে আবার চেষ্টা করুন।" : "Reload and try again."}
        </div>
        <button type="button" className="pm-btn pm-btn--primary" onClick={() => window.location.reload()}>
          {bn ? "রিলোড" : "Reload"}
        </button>
      </div>
    );
  }
}

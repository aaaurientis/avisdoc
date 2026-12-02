import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * Filet de sécurité : si une page plante, on affiche l'erreur (et un bouton
 * pour recharger) au lieu d'un écran blanc. Le message aide au diagnostic.
 */
export default class ErreurBoundary extends Component<{ children: ReactNode }, { erreur: Error | null }> {
  state = { erreur: null as Error | null };

  static getDerivedStateFromError(erreur: Error) {
    return { erreur };
  }

  componentDidCatch(erreur: Error, info: ErrorInfo) {
    console.error("Hub : erreur d'affichage", erreur, info.componentStack);
  }

  render() {
    const { erreur } = this.state;
    if (!erreur) return this.props.children;
    return (
      <div style={{ maxWidth: 640, margin: "64px auto", padding: "0 16px", fontFamily: "Inter, system-ui, sans-serif", color: "#122330" }}>
        <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Cette page n'a pas pu s'afficher</h1>
        <p style={{ fontSize: 14, color: "#576675", margin: "0 0 16px" }}>
          Rechargez la page. Si l'erreur revient, envoyez le message ci-dessous à l'équipe technique.
        </p>
        <pre style={{ whiteSpace: "pre-wrap", fontSize: 12.5, background: "#F1F5F9", borderRadius: 12, padding: 12, margin: "0 0 16px" }}>
          {erreur.message}
        </pre>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={() => window.location.reload()} style={{ height: 40, padding: "0 18px", borderRadius: 999, border: 0, background: "#20A2D5", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
            Recharger
          </button>
          <button type="button" onClick={() => { window.location.hash = "#/dashboard"; window.location.reload(); }} style={{ height: 40, padding: "0 18px", borderRadius: 999, border: "1px solid #DFE6EC", background: "#fff", color: "#122330", fontWeight: 600, cursor: "pointer" }}>
            Tableau de bord
          </button>
        </div>
      </div>
    );
  }
}

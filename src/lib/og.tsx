import { ImageResponse } from "next/og";

export function renderFestraOgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background:
            "linear-gradient(135deg, #0f172a 0%, #1e3a8a 60%, #2563eb 100%)",
          color: "#ffffff",
          padding: "64px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "64px",
              height: "64px",
              borderRadius: "16px",
              background: "#2563eb",
              border: "2px solid rgba(255,255,255,0.4)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "36px",
              fontWeight: 900,
            }}
          >
            F
          </div>
          <div
            style={{
              fontSize: "38px",
              fontWeight: 900,
              letterSpacing: "0.04em",
            }}
          >
            FESTRA.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            maxWidth: "960px",
          }}
        >
          <div
            style={{
              fontSize: "20px",
              fontWeight: 700,
              color: "#93c5fd",
              textTransform: "uppercase",
              letterSpacing: "0.1em",
            }}
          >
            Accredited Campus Event Operations &amp; Judging Platform
          </div>
          <div style={{ fontSize: "58px", fontWeight: 900, lineHeight: 1.08 }}>
            The Operating System for College Hackathons &amp; Tech Fests.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: "28px",
            fontSize: "20px",
            color: "#cbd5e1",
            fontWeight: 600,
          }}
        >
          <span>QR Gate Passes</span>
          <span>•</span>
          <span>Git Commit Audits</span>
          <span>•</span>
          <span>Gaussian Z-Score Rubrics</span>
          <span>•</span>
          <span>NAAC IQAC Dossiers</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}

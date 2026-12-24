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
          background: "#ffb81f",
          color: "#132126",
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
              background: "#132126",
              color: "#ffb81f",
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
            Feriapass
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
          <div style={{ fontSize: "104px", fontWeight: 900, lineHeight: 1.08 }}>
            One pass runs the whole fest.
          </div>
        </div>

        <div style={{ display: "flex", fontSize: "30px" }}>
          QR passes, gate check-in, judging, certificates and NAAC reports
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}

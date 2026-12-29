import { ImageResponse } from "next/og";

export const size = {
  width: 1200,
  height: 630
};

export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          backgroundColor: "#111110",
          color: "#f5f2eb",
          display: "flex",
          flexDirection: "column",
          height: "100%",
          justifyContent: "space-between",
          padding: "64px 78px",
          position: "relative",
          width: "100%"
        }}
      >
        <div
          style={{
            alignItems: "center",
            display: "flex",
            gap: 20
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 7
            }}
          >
            {[0, 3, 6].map((start) => (
              <div
                key={start}
                style={{ alignItems: "center", display: "flex", gap: 7 }}
              >
                {Array.from({ length: 3 }, (_, offset) => {
                  const index = start + offset;
                  return (
                    <div
                      key={index}
                      style={{
                        background: index === 2 ? "#f5b700" : "#a6a298",
                        borderRadius: "50%",
                        height: index === 2 ? 18 : 13,
                        opacity: index === 2 ? 1 : 0.48,
                        width: index === 2 ? 18 : 13
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
          <div
            style={{
              color: "#a6a298",
              fontSize: 17,
              fontWeight: 700,
              letterSpacing: "0.24em"
            }}
          >
            THINK FOR YOURSELF
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div
            style={{
              color: "#f5f2eb",
              fontSize: 96,
              fontWeight: 800,
              letterSpacing: "-0.06em",
              lineHeight: 1
            }}
          >
            OUTLIER
          </div>
          <div
            style={{
              color: "#a6a298",
              fontSize: 32,
              letterSpacing: "-0.02em"
            }}
          >
            Think Different. Beat the Crowd.
          </div>
        </div>

        <div
          style={{
            alignItems: "center",
            border: "1px solid #2e2d29",
            borderRadius: 16,
            display: "flex",
            gap: 22,
            padding: "18px 22px",
            width: 438
          }}
        >
          <div
            style={{
              color: "#a6a298",
              fontSize: 13,
              fontWeight: 700,
              letterSpacing: "0.16em",
              whiteSpace: "nowrap"
            }}
          >
            RARITY
          </div>
          <div
            style={{
              background: "#2e2d29",
              borderRadius: 99,
              display: "flex",
              height: 8,
              overflow: "hidden",
              width: 220
            }}
          >
            <div
              style={{
                background: "#f5b700",
                borderRadius: 99,
                height: "100%",
                width: "12%"
              }}
            />
          </div>
          <div
            style={{
              color: "#f5b700",
              fontFamily: "monospace",
              fontSize: 16,
              fontWeight: 700
            }}
          >
            2%
          </div>
        </div>
      </div>
    ),
    size
  );
}

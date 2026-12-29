import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180
};

export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          alignItems: "center",
          background: "#111110",
          display: "flex",
          height: "100%",
          justifyContent: "center",
          width: "100%"
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 10
          }}
        >
          {[0, 3, 6].map((start) => (
            <div
              key={start}
              style={{ alignItems: "center", display: "flex", gap: 10 }}
            >
              {Array.from({ length: 3 }, (_, offset) => {
                const index = start + offset;
                return (
                  <div
                    key={index}
                    style={{
                      background: index === 2 ? "#f5b700" : "#a6a298",
                      borderRadius: "50%",
                      height: index === 2 ? 28 : 20,
                      opacity: index === 2 ? 1 : 0.48,
                      width: index === 2 ? 28 : 20
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    ),
    size
  );
}

export default function Loading() {
  return (
    <div style={{ padding: "24px", maxWidth: "1400px", margin: "0 auto" }}>
      <div
        className="card"
        style={{
          height: "64px",
          marginBottom: "16px",
          background: "var(--surface-muted, #f1f5f9)",
          borderRadius: "12px",
        }}
      />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          gap: "16px",
          marginBottom: "20px",
        }}
      >
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="card"
            style={{
              height: "110px",
              background: "var(--surface-muted, #f1f5f9)",
              borderRadius: "12px",
            }}
          />
        ))}
      </div>
      <div
        className="card"
        style={{
          height: "360px",
          background: "var(--surface-muted, #f1f5f9)",
          borderRadius: "12px",
        }}
      />
    </div>
  );
}

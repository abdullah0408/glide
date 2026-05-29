export default function HomePage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif",
      }}
    >
      <section style={{ textAlign: "center" }}>
        <h1 style={{ margin: 0, fontSize: 28 }}>Glide GitHub Connector</h1>
        <p style={{ color: "#666" }}>Central GitHub App bridge for Glide.</p>
      </section>
    </main>
  );
}

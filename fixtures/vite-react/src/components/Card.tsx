export default function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <article style={{ border: '1px solid #ccc', padding: 16, width: 200 }}>
      <h2>{title}</h2>
      {children}
    </article>
  );
}

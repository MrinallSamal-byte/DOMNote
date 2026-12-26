import Link from 'next/link';

export default function About() {
  return (
    <main>
      <h1>About us</h1>
      <p>We sell three plans and nothing else.</p>
      <Link href="/">Back home</Link>
    </main>
  );
}

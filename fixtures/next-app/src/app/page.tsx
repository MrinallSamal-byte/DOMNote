import Link from 'next/link';
import BuyButton from '../components/BuyButton';
import Card from '../components/Card';

const plans = ['Basic', 'Pro', 'Team'];

export default function Home() {
  return (
    <main>
      <h1>Choose a plan</h1>
      <section style={{ display: 'flex', gap: 16 }}>
        {plans.map((name) => (
          <Card key={name} title={name}>
            <BuyButton name={name} />
          </Card>
        ))}
      </section>
      <Link href="/about">About us</Link>
    </main>
  );
}

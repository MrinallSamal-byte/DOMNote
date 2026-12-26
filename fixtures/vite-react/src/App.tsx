import BuyButton from './components/BuyButton';
import Card from './components/Card';

const plans = ['Basic', 'Pro', 'Team'];

export default function App() {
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
    </main>
  );
}

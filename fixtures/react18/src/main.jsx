import { createRoot } from 'react-dom/client';

function Greeting({ name }) {
  return (
    <section>
      <h1>Hello {name}</h1>
      <button type="button">Say hello</button>
    </section>
  );
}

createRoot(document.getElementById('root')).render(<Greeting name="there" />);

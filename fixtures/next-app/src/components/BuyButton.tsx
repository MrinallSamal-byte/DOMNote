'use client';
import { useState } from 'react';

export default function BuyButton({ name }: { name: string }) {
  const [bought, setBought] = useState(false);
  return (
    <button type="button" onClick={() => setBought(true)}>
      {bought ? 'Bought' : `Buy ${name}`}
    </button>
  );
}

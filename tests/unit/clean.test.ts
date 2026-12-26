import { describe, expect, it } from 'vitest';
import { cleanHref, cleanText, cleanUrl, hideSecrets, stripInvisible } from '../../src/core/clean';

describe('hiding secrets', () => {
  // Fake keys, put together from parts so that no secret scanner takes them for real ones.
  const made = (prefix: string, rest: string) => `${prefix}${rest}`;
  it.each([
    made('sk-', 'live-51H8xQ2eZvKYlo2C0demo1234567890'),
    made('sk_', 'test_51H8xQ2eZvKYlo2C0demo1234567890'),
    made('sk-', 'ant-api03-AbCdEfGh1234567890abcdefgh'),
    made('ghp_', 'abcdefghijklmnopqrstuvwxyz0123456789'),
    made('github_', 'pat_11ABCDEFG0abcdefghij_klmnopqrstuvwxyz'),
    made('AKIA', 'IOSFODNN7EXAMPLE'),
    made('AIza', 'SyD-9tSrke72PouQMnMX-a7eZSW0jkFMBWY'),
    made('xox', 'b-123456789012-abcdefghijklmnop'),
    made('eyJhbGciOiJIUzI1NiJ9', '.eyJzdWIiOiIxMjM0NSJ9.sflKxwRJSMeKKF2QT4'),
    made('Bearer ', 'abcdef0123456789abcdef'),
    made('api_key=', '9f8e7d6c5b4a39281706'),
    'someone@fixture.example',
    'first.last+tag@sub.domain.co.uk',
    '4111 1111 1111 1111',
    '4242-4242-4242-4242',
    '378282246310005',
    'aB3dE5fG7hI9jK1lM3nO5pQ7rS9tU1vW3xY5z',
  ])('hides %s', (secret) => {
    const out = hideSecrets(`before ${secret} after`);
    expect(out).not.toContain(secret);
    expect(out).toContain('[hidden]');
    expect(out.startsWith('before ')).toBe(true);
  });

  it.each([
    'Everything for your desk. Sent the same day!',
    'Order #1234567890123 shipped', // 13 digits that fail the card check
    'Call us on 555 0100',
    'bg-blue-600 px-3 py-1 text-white hover:bg-blue-700',
    'the-quick-brown-fox-jumps-over-the-lazy-dog-again-and-again',
    'https://shop.example/products/very-long-product-name-in-the-address',
    'Version 2.6.12 costs $20 a month',
    'supercalifragilisticexpialidocious',
    'Password must have 8 characters',
    '@handle and price@20',
  ])('leaves ordinary text alone: %s', (text) => {
    expect(hideSecrets(text)).toBe(text);
  });
});

describe('invisible characters', () => {
  it('removes controls, zero-width characters and direction overrides', () => {
    expect(stripInvisible('a\u0000b\u200bc\u202ed\u2066e\ufefff\u00adg')).toBe('abcdefg');
  });
  it('keeps tabs and line breaks', () => {
    expect(stripInvisible('a\tb\nc')).toBe('a\tb\nc');
  });
  it('collapses and cuts without splitting a pair', () => {
    expect(cleanText('  a \n\n b  ', 10)).toBe('a b');
    expect(cleanText('ab😀', 3)).toBe('ab');
  });
});

describe('addresses in notes', () => {
  it('keeps the names of query keys and drops their values', () => {
    expect(cleanUrl('https://user:pw@shop.example/a?token=abc123&q=lamp#section')).toBe(
      'https://shop.example/a?token=&q=',
    );
    expect(cleanUrl('http://localhost:3000/app#/cart?id=9')).toBe(
      'http://localhost:3000/app#/cart',
    );
    expect(cleanHref('/reset?code=SECRET&x=1#top')).toBe('/reset?code=&x=');
    expect(cleanHref('mailto:someone@fixture.example')).toBe('mailto:[hidden]');
    expect(cleanHref('data:image/png;base64,AAAA')).toBe('data:[hidden]');
    expect(cleanHref('products.html?ref=hero')).toBe('products.html?ref=');
  });
});

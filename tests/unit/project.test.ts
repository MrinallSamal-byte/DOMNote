import { describe, expect, it } from 'vitest';
import {
  briefId,
  isDevAddress,
  KEY_ALPHABET,
  newProjectKey,
  originOf,
  routeKey,
} from '../../src/core/project';

describe('route keys', () => {
  it.each([
    ['https://shop.example/', '/'],
    ['https://shop.example', '/'],
    ['https://shop.example/about/', '/about'],
    ['https://shop.example/about///', '/about'],
    ['https://shop.example/search?q=lamp&page=2', '/search'],
    ['https://shop.example/search/?q=lamp', '/search'],
    ['https://shop.example/docs#install', '/docs'],
    ['https://shop.example/#/cart', '/#/cart'],
    ['https://shop.example/app/#/cart/?x=1', '/app#/cart'],
    ['https://shop.example/#!/cart', '/#!/cart'],
    ['https://shop.example/#/', '/#/'],
    ['not an address', '/'],
  ])('%s is %s', (url, key) => {
    expect(routeKey(url)).toBe(key);
  });
});

describe('addresses', () => {
  it('gives file pages one shared origin', () => {
    expect(originOf('file:///tmp/a.html')).toBe('file://');
    expect(originOf('http://localhost:3000/a')).toBe('http://localhost:3000');
  });

  it('looks up source lines only on local or marked addresses', () => {
    for (const url of [
      'http://localhost:3000/',
      'http://app.localhost/',
      'http://127.0.0.1:5173/',
      'http://[::1]:8080/',
    ]) {
      expect(isDevAddress(url), url).toBe(true);
    }
    for (const url of [
      'https://shop.example/',
      'http://localhost.shop.example/',
      'http://notlocalhost/',
      'file:///x.html',
    ]) {
      expect(isDevAddress(url), url).toBe(false);
    }
    expect(isDevAddress('https://dev.shop.example/x', ['https://dev.shop.example'])).toBe(true);
  });
});

describe('brief IDs', () => {
  it('uses four characters from the alphabet', () => {
    const key = newProjectKey();
    expect(key).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$/);
    expect(KEY_ALPHABET).not.toMatch(/[01ILOU]/);
    expect(briefId({ key: '7F3K' }, 2)).toBe('DN-7F3K-2');
  });
});

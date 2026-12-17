import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { App } from '../src/App';

describe('App', () => {
  it('renders the game title in Turkish', () => {
    expect(renderToStaticMarkup(<App />)).toContain('Türkiye&#x27;nin En Zenginleri');
  });
});

import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { App } from '../../src/ui/App';

test('отображает основной сценарий приложения', () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: 'Финансовый советник' })).toBeInTheDocument();
});

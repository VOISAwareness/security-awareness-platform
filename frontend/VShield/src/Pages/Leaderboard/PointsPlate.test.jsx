import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PointsPlate } from './PointsPlate';

it('shows and hides points', () => {
  const { rerender } = render(<PointsPlate pts="100" />);
  expect(screen.getByText('100')).toBeInTheDocument();

  rerender(<PointsPlate pts="100" hidden />);
  expect(screen.queryByText('100')).not.toBeInTheDocument();
});
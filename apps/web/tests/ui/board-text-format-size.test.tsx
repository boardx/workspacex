import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BoardTextFormatControls } from '@/components/whiteboard/board-text-format-controls';

afterEach(cleanup);

it('uses the existing reset semantics when a text preset is selected from the compact format menu', () => {
  const change = vi.fn();
  const text = { preset: 'body', bold: false, fontSize: 22 } as const;
  const view = render(<BoardTextFormatControls text={text} onChange={change} />);
  const preset = screen.getByRole('combobox', { name: '样式预设' });
  expect(preset).toHaveValue('body');
  fireEvent.change(preset, { target: { value: 'title' } });
  expect(change).toHaveBeenCalledWith({ preset: 'title' }, true);
  view.rerender(<BoardTextFormatControls text={text} onChange={change} disabled />);
  expect(preset).toBeDisabled();
  view.rerender(<BoardTextFormatControls text={text} onChange={change} sticky />);
  expect(screen.queryByRole('combobox', { name: '样式预设' })).toBeNull();
});

it('keeps partial digits local, accepts a valid replacement and discards an unfinished value on blur', () => {
  const change = vi.fn();
  const props = { text: { fontSize: 18 }, onChange: change };
  const view = render(<BoardTextFormatControls {...props}/>);
  const field = screen.getByRole('spinbutton', { name: '字号' });
  fireEvent.change(field, { target: { value: '3' } });
  expect(field).toHaveValue(3);
  expect(change).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: '36' } });
  expect(change).toHaveBeenCalledTimes(1);
  expect(change).toHaveBeenCalledWith({ preset: 'body', fontSize: 36 });
  view.rerender(<BoardTextFormatControls {...props} text={{fontSize:36}}/>);
  fireEvent.change(field, { target: { value: '300' } });
  fireEvent.blur(field);
  expect(field).toHaveValue(36);
  expect(change).toHaveBeenCalledTimes(1);
  fireEvent.change(field, { target: { value: '2' } });
  view.rerender(<BoardTextFormatControls {...props} text={{fontSize:42}} disabled/>);
  expect(field).toHaveValue(42);
  expect(field).toBeDisabled();
});

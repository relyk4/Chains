// Days off by month (#569): the cell figures per unit × federal setting, and the Average per person row
// (model/timeOffFigures.ts).
import { expect, test } from 'bun:test';
import { amount, average, cellLines } from '../src/model/timeOffFigures';
import type { MonthOff } from '../../shared/timeoff';

const m = (pto: number, holiday = 0, federal = 0): MonthOff => ({ pto, holiday, federal, booked: 0 });

test('an amount is days × the day length in hours, or plain days; halves kept', () => {
  expect([amount(2.5, 'h', 8), amount(2.5, 'd', 8), amount(0.5, 'h', 7.5)]).toEqual(['20 h', '2.5 d', '3.75 h']);
});

test('a cell is one PTO + Holiday figure, split into PTO over Holiday while federal holidays are on', () => {
  const jan = m(2, 1, 1);
  expect(cellLines(jan, false, 'h', 8)).toEqual(['24 h']);
  expect(cellLines(jan, false, 'd', 8)).toEqual(['3 d']);
  expect(cellLines(jan, true, 'h', 8)).toEqual(['24 h', '8 h']);
  expect(cellLines(jan, true, 'd', 8)).toEqual(['3 d', '1 d']);
  // A federal holiday alone still splits; with the setting off it isn't counted at all: a muted 0.
  expect(cellLines(m(0, 0, 2), true, 'h', 8)).toEqual(['0 h', '16 h']);
  expect(cellLines(m(0, 0, 2), false, 'h', 8)).toEqual([]);
  expect(cellLines(m(0), true, 'h', 8)).toEqual([]);
});

test('the average divides the team total by everyone listed: whole hours, days to one decimal place', () => {
  const dec = m(45, 6, 11); // 51 days = 408 h as PTO, 11 days = 88 h as Holiday (#569's December example)
  expect(average(dec, true, 'h', 8, 11)).toEqual({ text: '45 h', sum: '(408 h PTO and Holiday + 88 h federal) ÷ 11 people = 45 h' });
  expect(average(dec, true, 'd', 8, 11)).toEqual({ text: '5.6 d', sum: '(51 d PTO and Holiday + 11 d federal) ÷ 11 people = 5.6 d' });
  expect(average(dec, false, 'h', 8, 11)).toEqual({ text: '37 h', sum: '408 h PTO and Holiday ÷ 11 people = 37 h' });
});

test('a person with no time off still counts in the divisor; one person says "person"', () => {
  expect(average(m(3), false, 'h', 8, 2).text).toBe('12 h');
  expect(average(m(1), false, 'h', 8, 1).sum).toBe('8 h PTO and Holiday ÷ 1 person = 8 h');
  expect(average(m(0), true, 'd', 8, 0).text).toBe('0 d');
});

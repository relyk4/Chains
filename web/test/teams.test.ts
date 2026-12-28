// The teams a plan's items name (Metrics' Team picker, the Team field's list): one entry per team (#833).
import { expect, test } from 'bun:test';
import { planTeams } from '../src/model/compute';

test('a team written with other capitals or spaces around it is one entry, named as first written', () => {
  expect(planTeams([{ team: 'Web' }, { team: ' Data platform' }, { team: 'data platform  ' }, { team: '' }, { team: '  ' }, { team: 'WEB' }]))
    .toEqual([{ key: 'data platform', name: 'Data platform' }, { key: 'web', name: 'Web' }]);
});

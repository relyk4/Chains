/** A made-up plan of n items for the long-list checks (smoke-lists.mjs, tests/visual/lists.ts): objectives of 5 features of 9
 *  tasks, with a milestone or an external now and then. The same plan every time but for its dates, which are around today. */
export function bigPlan(n) {
  const now = Date.now(), day = k => new Date(now + k * 864e5).toISOString().slice(0, 10), pick = (l, i) => l[i % l.length];
  const people = ['Ana Ruiz', 'Ben Okafor', 'Cy Tan', 'Dee Park', 'Zed New'], releases = [1, 2, 3].map(k => ({id: 'r' + k, name: 'Release ' + k, due: day(40 * k)})), items = [];
  let obj, feat, prev;
  for (let i = 0; i < n; i++) {
    const id = 'i' + i;
    if (i % 51 === 0) {obj = id; items.push({id, type: 'obj', parent: null, name: `Objective ${i}`, owner: pick(people, i)})}
    else if (i % 51 % 10 === 1) {feat = id; prev = undefined; items.push({id, type: 'feat', parent: obj, name: `Feature ${i} with a name of usual length`, owner: pick(people, i), rel: pick(releases, i).id})}
    else if (i % 97 === 0) items.push({id, type: i % 2 ? 'ms' : 'ext', parent: null, name: `${i % 2 ? 'Milestone' : 'External'} ${i}`, due: day(i % 90), status: i % 2 ? 'todo' : 'pending'});
    else {
      const s = i * 7 % 200 - 60;
      items.push({id, type: 'task', parent: feat, name: `Task ${i} does something useful for the team`, owner: pick(people, i), status: pick(['todo', 'doing', 'done'], i), startBy: day(s), due: day(s + 3 + i % 9), sp: i % 8,
        deps: prev && i % 3 ? [{id: prev, type: 'FS'}] : [], notes: i % 4 ? '' : `Note ${i}\nsecond line`, key: 'ABC-' + i});
      prev = id;
    }
  }
  return {title: `Long lists ${n}`, items, releases, prio: items.filter(x => x.type === 'task').slice(0, n / 4).map(x => x.id)};
}

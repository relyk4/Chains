// A Jira-style export of n rows, for the large-file tests and measurements (#655): one initiative, epics of 99 stories
// each, every story waiting on the story before it in its epic. The same text every time: fixed keys, owners and dates.
export function bigCsv(n: number): string {
  const out = ['Summary,Issue key,Issue id,Issue Type,Parent,Status,Assignee,Due date,Inward issue link (Blocks),Fix Version/s,Labels'];
  const owners = ['Ana Ruiz', 'Ben Okafor', 'Cy Tan', 'Dee Park', 'Zed New'], st = ['To Do', 'In Progress', 'Done'];
  out.push('Platform programme,BIG-1,1,Initiative,,In Progress,Pat Lead,2027-12-17,,,');
  let epic = '';
  for (let i = 2; out.length <= n; i++) {
    const k = `BIG-${i}`, day = String(1 + i % 28).padStart(2, '0'), mon = String(1 + i % 12).padStart(2, '0');
    if ((i - 2) % 100 === 0) { epic = k; out.push(`Epic ${1 + (i - 2) / 100},${k},${i},Epic,BIG-1,In Progress,${owners[i % 5]},2027-${mon}-${day},,R${1 + i % 4},`); continue }
    out.push(`Story ${i} of ${epic},${k},${i},Story,${epic},${st[i % 3]},${owners[i % 5]},2027-${mon}-${day},${(i - 2) % 100 === 1 ? '' : `BIG-${i - 1}`},R${1 + i % 4},team-${i % 7}`);
  }
  return out.join('\n') + '\n';
}

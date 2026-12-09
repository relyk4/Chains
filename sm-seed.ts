import { sample } from './web/src/model/core';
const S = sample(); S.view = 'story'; delete (S as { sample?: boolean }).sample;
const r = await fetch('http://localhost:12017/api/plans', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User': 'me' }, body: JSON.stringify({ name: 'Data platform', data: S }) });
console.log(r.status);

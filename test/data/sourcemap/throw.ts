interface Thing {
  a: number;
}

function boom(t: Thing): never {
  throw new Error(`boom ${t.a}`);
}

try {
  boom({ a: 1 });
} catch (e) {
  const frame = String((e as Error).stack).split('\n').filter((l) => l.indexOf('at boom') >= 0)[0] || '';
  const match = /throw\.ts:(\d+):(\d+)/.exec(frame);
  console.log(`frame ${match ? `${match[1]}:${match[2]}` : 'unmapped'}`);
}
